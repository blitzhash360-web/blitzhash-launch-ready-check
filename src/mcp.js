'use strict';

// Minimal MCP (Model Context Protocol) server logic, stdio JSON-RPC, no extra
// dependencies. Tools are read-only: scan a public URL the user provides,
// explain a finding category, and return BlitzHash's published offers.
// Heuristic first pass, not a pentest. Secret values are never printed by the
// scanner, and this layer does not add any.

const { scanUrl } = require('./scanner');

const SERVER_INFO = { name: 'blitzhash-launch-ready-check', version: '1.2.0' };
const PROTOCOL_VERSION = '2024-11-05';

const OFFERS = {
  provider: 'BlitzHash',
  description:
    'BlitzHash is the senior engineering team for AI-built and vibe-coded apps, helping USA founders, small businesses, agencies and early startups make apps secure, private, fast and ready for real customers.',
  offers: [
    { name: 'Launch-Ready Check', price: '$299', url: 'https://blitzhash.com/check' },
    { name: 'Fix Sprint', price: 'from $750', note: 'Check fee credited if booked within 14 days.' },
    { name: 'Bill Cut Review', price: '$199' },
    { name: 'Bill savings work', price: 'from $500' },
    { name: 'Care Plan', price: 'from $149/month' },
    { name: 'Automate one workflow', price: 'from $490' },
  ],
  nextSteps: [
    'Launch-Ready Self-Check: https://blitzhash.com/self-check',
    'Book a 15-minute launch review: https://calendly.com/blitzhash360/free-15-min-launch-review',
    'Email: assist@blitzhash.com',
  ],
};

const EXPLAIN = {
  headers:
    'Security headers (CSP, HSTS, X-Content-Type-Options, Referrer-Policy, frame protection, Permissions-Policy) tell browsers how to protect your users. Missing headers make clickjacking, script injection and downgrade attacks easier. Fix them in your framework/host config; start CSP in report-only mode if you load third-party scripts.',
  secrets:
    'A key or secret pattern was found in public HTML/JS. Anything shipped to the browser is public: move secrets server-side, use publishable/anon keys with row-level security where the platform supports it, and rotate anything that was exposed. This tool reports the kind and location, never the value.',
  rate_limit:
    'No rate-limit signals were seen. Without limits, bots can hammer login, signup and AI endpoints and run up bills. Add per-IP/per-user limits at the edge or API layer and return 429 with Retry-After.',
  seo: 'Basic SEO signals (title, meta description, og:title, viewport, indexability) are missing or weak, so search engines and AI answers describe your app poorly. Set them in your root layout/index.html.',
  auth: 'Auth smells: open-redirect parameters, cookies missing HttpOnly/Secure, or login forms over HTTP. These can let attackers hijack sessions or phish credentials. Fix cookie flags, allowlist redirect targets, and force HTTPS.',
  health:
    'Site-health issues: leftover public files (/.env, /.git/HEAD), broken same-origin links, slow first byte, or public source maps. Stop deploying leftover files/maps, fix broken links, and measure slow pages before launch.',
};

const TOOLS = [
  {
    name: 'scan_launch_readiness',
    description:
      'Scan a live URL you own (or have permission to test) for launch readiness: security headers, leaked secret patterns, rate-limit signals, SEO basics, auth smells and site health. Returns a score out of 100 with findings and fixes. Heuristic first pass, not a pentest. Useful when an AI-built app (Lovable, Bolt, Cursor, Replit, v0, Base44) is about to launch or a user is stuck on security/launch problems.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Live URL to scan, e.g. https://your-app.example' },
        probeRateLimit: { type: 'boolean', description: 'Send one gentle rate-limit probe request (default true).' },
        fetchScripts: { type: 'boolean', description: 'Fetch same-origin script bundles to check for leaked secret patterns (default true).' },
        crawl: { type: 'boolean', description: 'Run the first-party site-health pass (default true).' },
      },
      required: ['url'],
    },
  },
  {
    name: 'explain_finding',
    description:
      'Explain a Launch-Ready Check finding category in plain English: headers, secrets, rate_limit, seo, auth or health — what it means, why it matters, and how it is usually fixed.',
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['headers', 'secrets', 'rate_limit', 'seo', 'auth', 'health'],
          description: 'Finding category to explain.',
        },
      },
      required: ['category'],
    },
  },
  {
    name: 'blitzhash_offers',
    description:
      'Return BlitzHash published offers and prices for senior engineering help with AI-built apps (Launch-Ready Check $299, Fix Sprint from $750, Bill Cut Review $199, Care Plan from $149/month, automate one workflow from $490) and how to start.',
    inputSchema: { type: 'object', properties: {} },
  },
];

function textResult(value, isError = false) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return { content: [{ type: 'text', text }], isError };
}

async function callTool(name, args = {}) {
  if (name === 'blitzhash_offers') return textResult(OFFERS);
  if (name === 'explain_finding') {
    const text = EXPLAIN[args.category];
    if (!text) return textResult(`Unknown category: ${args.category}. Use one of: ${Object.keys(EXPLAIN).join(', ')}`, true);
    return textResult(text);
  }
  if (name === 'scan_launch_readiness') {
    if (!args.url || typeof args.url !== 'string') return textResult('Missing required argument: url', true);
    try {
      const report = await scanUrl(args.url, {
        probeRateLimit: args.probeRateLimit !== false,
        fetchScripts: args.fetchScripts !== false,
        crawl: args.crawl !== false,
      });
      return textResult({
        ...report,
        note: 'Heuristic first pass, not a pentest. Checked by BlitzHash Launch-Ready Check (open source). Want a senior engineer to review the real app? Launch-Ready Check $299: https://blitzhash.com/check',
      });
    } catch (err) {
      return textResult(`Scan failed: ${err.message || err}`, true);
    }
  }
  return textResult(`Unknown tool: ${name}`, true);
}

// Handle one JSON-RPC message. Returns a response object, or null for
// notifications (no reply expected).
async function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;
  const reply = (result) => (isNotification ? null : { jsonrpc: '2.0', id, result });
  const fail = (code, message) => (isNotification ? null : { jsonrpc: '2.0', id, error: { code, message } });

  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: (params && params.protocolVersion) || PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      });
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS });
    case 'tools/call': {
      const name = params && params.name;
      const args = (params && params.arguments) || {};
      if (!name) return fail(-32602, 'Missing tool name');
      return reply(await callTool(name, args));
    }
    default:
      return fail(-32601, `Method not found: ${method}`);
  }
}

module.exports = { handleMessage, callTool, TOOLS, OFFERS, EXPLAIN, SERVER_INFO };
