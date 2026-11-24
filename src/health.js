'use strict';

/**
 * First-party site-health pass for a URL you own: leftover sensitive paths,
 * same-origin broken links, slow first-byte times, and public source maps.
 * Capped, same-origin only, ordinary GET requests. Not a crawler for other people's sites.
 */

const DEFAULT_UA =
  'blitzhash-launch-ready-check/1.1 (+https://blitzhash.com; launch-readiness scanner; first-party site health)';

const SENSITIVE_PATHS = [
  '/.env',
  '/.env.local',
  '/.env.production',
  '/.env.development',
  '/.git/HEAD',
  '/.git/config',
  '/backup.sql',
  '/dump.sql',
  '/db.sql',
  '/id_rsa',
  '/.htpasswd',
  '/phpinfo.php',
  '/server-status',
  '/debug',
];

const MAX_PAGES = 20;
const MAX_LINKS_PER_PAGE = 30;
const SLOW_MS = 2000;

function sameOrigin(href, base) {
  try {
    const u = new URL(href, base);
    const b = new URL(base);
    if (u.origin !== b.origin) return null;
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

function collectHref(html, baseUrl) {
  const out = [];
  const seen = new Set();
  const re = /<(?:a|link|script|img)\b[^>]+(?:href|src)=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const abs = sameOrigin(m[1], baseUrl);
    if (!abs) continue;
    const path = new URL(abs).pathname;
    if (/\.(png|jpe?g|gif|svg|webp|ico|woff2?|ttf|eot|mp4|mp3)$/i.test(path)) continue;
    if (seen.has(abs)) continue;
    seen.add(abs);
    out.push(abs);
    if (out.length >= MAX_LINKS_PER_PAGE) break;
  }
  return out;
}

function collectScriptSrcs(html, baseUrl) {
  const out = [];
  const re = /<script[^>]+src=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const abs = sameOrigin(m[1], baseUrl);
    if (abs) out.push(abs);
  }
  return out;
}

async function timedGet(fetchImpl, url, timeoutMs, ua) {
  const started = Date.now();
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'user-agent': ua, accept: '*/*' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const finalUrl = res.url || url;
    let body = '';
    try { body = await res.text(); } catch { body = ''; }
    return {
      url,
      finalUrl,
      status: res.status,
      ok: res.ok,
      ms: Date.now() - started,
      body,
      headers: res.headers,
    };
  } catch (err) {
    return { url, error: err.message || String(err), ms: Date.now() - started };
  }
}

async function checkSiteHealth({ finalUrl, html, fetchImpl, timeoutMs = 8000, ua = DEFAULT_UA }) {
  const findings = [];
  const origin = new URL(finalUrl).origin;
  const probed = [];
  const pages = [];

  for (const p of SENSITIVE_PATHS) {
    const url = origin + p;
    const r = await timedGet(fetchImpl, url, timeoutMs, ua);
    probed.push({ path: p, status: r.status, ms: r.ms });
    if (r.status === 200 || r.status === 204) {
      findings.push({
        category: 'health',
        id: 'sensitive_path',
        severity: 'high',
        title: 'A leftover path is publicly reachable: ' + p,
        detail: url + ' returned HTTP ' + r.status + ' in ' + r.ms + 'ms. Visitors should not be able to fetch this.',
        fix: 'Remove or block ' + p + ' on the production host (and check the deploy output for other leftover files).',
      });
    }
  }

  const queue = collectHref(html, finalUrl).slice(0, MAX_PAGES);
  for (const url of queue) {
    const r = await timedGet(fetchImpl, url, timeoutMs, ua);
    pages.push({ url, status: r.status, ms: r.ms, error: r.error });
    if (r.error && !r.status) {
      findings.push({
        category: 'health',
        id: 'broken_link',
        severity: 'medium',
        title: 'A same-origin link failed to load',
        detail: url + ' — ' + r.error,
        fix: 'Fix or remove the broken link before customers hit it.',
      });
      continue;
    }
    if (r.status === 404 || r.status === 410) {
      findings.push({
        category: 'health',
        id: 'broken_link',
        severity: 'medium',
        title: 'A same-origin link is broken',
        detail: url + ' returned HTTP ' + r.status + '.',
        fix: 'Fix or remove the broken link before customers hit it.',
      });
    } else if (r.status && r.status >= 500) {
      findings.push({
        category: 'health',
        id: 'broken_link',
        severity: 'high',
        title: 'A same-origin link returned a server error',
        detail: url + ' returned HTTP ' + r.status + '.',
        fix: 'Fix the page or the rewrite rule that is failing.',
      });
    }
    if (r.ms >= SLOW_MS && r.status && r.status < 500) {
      findings.push({
        category: 'health',
        id: 'slow_page',
        severity: 'low',
        title: 'A page took more than 2 seconds to respond',
        detail: url + ' spent ' + r.ms + 'ms before the body arrived.',
        fix: 'Check hosting, cold starts and uncached work on that path. This is a first-byte signal, not a full lab test.',
      });
    }
  }

  const scripts = collectScriptSrcs(html, finalUrl).slice(0, 8);
  for (const src of scripts) {
    const mapUrl = src + '.map';
    const r = await timedGet(fetchImpl, mapUrl, timeoutMs, ua);
    if (r.status === 200) {
      findings.push({
        category: 'health',
        id: 'public_source_map',
        severity: 'high',
        title: 'A JavaScript source map is publicly downloadable',
        detail: mapUrl + ' returned HTTP 200. A human can reconstruct your original source from this.',
        fix: 'Stop serving .map files on production, and strip sourceMappingURL comments. See BlitzHash Shield.',
      });
    }
  }

  if (/sourceMappingURL\s*=/.test(html)) {
    findings.push({
      category: 'health',
      id: 'source_mapping_url',
      severity: 'medium',
      title: 'The page or an inline script points at a source map',
      detail: 'A sourceMappingURL comment was found on the start page.',
      fix: 'Strip sourceMappingURL comments from production output.',
    });
  }

  const exposed = findings.filter((f) => f.id === 'sensitive_path').length;
  const broken = findings.filter((f) => f.id === 'broken_link').length;
  const maps = findings.filter((f) => f.id === 'public_source_map' || f.id === 'source_mapping_url').length;
  const slow = findings.filter((f) => f.id === 'slow_page').length;
  let penalty = 0;
  penalty += Math.min(8, exposed * 8);
  penalty += Math.min(6, broken * 2);
  penalty += Math.min(4, maps * 4);
  penalty += Math.min(2, slow * 2);
  penalty = Math.min(10, penalty);

  return {
    findings,
    penalty,
    meta: { probed: probed.length, pages: pages.length, exposed, broken, maps, slow },
  };
}

module.exports = { checkSiteHealth, SENSITIVE_PATHS, collectHref };
