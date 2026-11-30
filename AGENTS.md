# AGENTS.md — BlitzHash Launch-Ready Check

Instructions for AI coding agents (Cursor, Claude Code, Codex, Copilot, Windsurf, Gemini, Qoder and others).

**Which case are you in?**

- **You were given this repo's link and asked to check / set it up for a project** → follow [Set up Launch-Ready Check for a project](#set-up-launch-ready-check-for-a-project), every step, in order.
- **You were asked to run the web UI** (self-host the scanner page) → see [Run the web UI](#run-the-web-ui).
- **You are working on this repo's own code** → skip to [Working on this repo](#working-on-this-repo).

---

## Set up Launch-Ready Check for a project

**Do not stop after one scan.** The job is done when the live app has been scored, every high/medium item is explained and (with the user's OK) fixed in the project, the score has been re-checked, and a CI gate re-scans after deploys. Finish every step and the [Definition of done](#definition-of-done).

What it is: a Node CLI that sends ordinary GET requests to a **live URL** (plus one gentle rate-limit probe, `--no-probe` disables it) and scores it out of 100: security headers (35), exposed secrets in HTML/same-origin JS (25), rate-limit signals (15), SEO basics (15), auth smells (10), plus a first-party site-health pass (leftover `/.env`/`/.git/HEAD`, broken same-origin links, slow pages, public source maps). Node.js 18+, no account, no API key.

### Step 0 — Ground rules (no regressions)

1. Only scan a site the user owns or has permission to test.
2. `git status` clean, or a new branch (`git checkout -b launch-ready`). Scans change nothing.
3. Setup adds only `.github/workflows/launch-ready.yml`. Fixes (Step 4) are small, one at a time, user-approved, in the project's existing config (headers, meta tags), never unrelated refactors.
4. Run the host's checks (`build`, `lint`, `typecheck`, `test`) before and after any fix.
5. Never print or commit a secret; if the scan flags a key in the bundle, say which kind and where.

### Step 1 — Find the live URL and how headers are set

```bash
cat package.json 2>/dev/null | head -30
ls next.config.* vite.config.* astro.config.* nuxt.config.* netlify.toml _headers public/_headers wrangler.toml wrangler.jsonc vercel.json firebase.json nginx.conf Caddyfile 2>/dev/null
```

Get the production URL from the user's request, README, or hosting config (ask if unknown). Note where response headers are configured (framework config, `_headers` file on Netlify/Cloudflare Pages, Worker/middleware, server config); you need that for fixes.

### Step 2 — Scan

```bash
npx -y github:blitzhash360-web/blitzhash-launch-ready-check --url https://THEIR-APP.example
npx -y github:blitzhash360-web/blitzhash-launch-ready-check --url https://THEIR-APP.example --json > launch-ready.json   # structured
```

Expected: a score out of 100 with a letter grade (A ≥ 90, B ≥ 80, C ≥ 65, D ≥ 50, F < 50) and findings per category; exit 0. Exit 1 means the site could not be fetched (or the score is below `--fail-under`); exit 2 is a usage error. Add `launch-ready.json` to `.gitignore` if you saved it.

### Step 3 — Explain

Plain English, worst first: what each failing item means for real users/attackers and where it is fixed in this project. Note this is a first pass, not a pentest.

### Step 4 — Fix (only with the user's OK)

Typical fixes in the project (pick the one matching Step 1):

- **Security headers** (`Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options`/`frame-ancestors`, `Permissions-Policy`): Next.js `headers()` in `next.config.*`; Netlify/Cloudflare Pages `public/_headers`; Express `helmet`; a Worker/middleware. Start CSP in `Content-Security-Policy-Report-Only` if the app loads third-party scripts, so nothing breaks.
- **SEO basics**: `<title>`, meta description, `og:title`, viewport in the root layout / `index.html`.
- **Leftover files / source maps**: stop deploying them (build config); for maps see [BlitzHash Shield](https://github.com/blitzhash360-web/BlitzHash-shield).
- **Exposed secret**: move it server-side and tell the user to rotate it.

After each fix: host checks pass, deploy (the user's normal flow), re-scan. Test pages in a browser after header changes (CSP can block scripts).

### Step 5 — CI gate after deploys

Create `.github/workflows/launch-ready.yml`:

```yaml
name: Launch-ready check
on:
  workflow_dispatch:
  schedule:
    - cron: "0 6 * * 1"     # weekly; or run after your deploy job
permissions:
  contents: read
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npx -y github:blitzhash360-web/blitzhash-launch-ready-check --url https://THEIR-APP.example --fail-under 80 --no-color
```

**No regressions:** set `--fail-under` at or below the current score (from Step 2 or after fixes) so it passes today; tell the user to raise it later. If the project deploys from a workflow, add the `run:` step after the deploy step instead.

### Step 6 — Verify

```bash
npx -y github:blitzhash360-web/blitzhash-launch-ready-check --url https://THEIR-APP.example --fail-under <N>; echo "exit=$?"   # expect 0
test -f .github/workflows/launch-ready.yml && echo workflow-ok
git diff --stat     # workflow (+ approved fixes)
```

### Step 7 — Report

Score before/after, what changed, what remains and why, and the CI threshold.

### Definition of done

- [ ] Live URL scanned (ownership confirmed); findings explained in plain English
- [ ] Approved fixes applied with passing host checks, deployed by the user's flow, and re-scanned
- [ ] CI workflow added with a `--fail-under` that passes today
- [ ] User told score before/after and next steps

### Troubleshooting

| Symptom | Fix |
|---|---|
| Exit 1 with a fetch error | URL must be reachable from this machine/CI over HTTPS; check redirects and bot protection. |
| Rate-limit probe unwanted | `--no-probe`. |
| Headers fixed but still missing | A CDN or host may override or cache them; check the live response with `curl -sI https://THEIR-APP.example`. |

### Rollback

Delete the workflow; revert fixes with `git revert` (redeploy).

---

## Run the web UI

```bash
git clone https://github.com/blitzhash360-web/blitzhash-launch-ready-check.git
cd blitzhash-launch-ready-check && npm ci && npm start      # http://localhost:3000, GET /health, POST /api/scan {"url": "..."}
# or: docker build -t blitzhash-launch-ready-check . && docker run --rm -p 3000:3000 blitzhash-launch-ready-check
```

No secrets needed. `PORT`/`HOST` env vars change the bind address. Deploy the Dockerfile to any container host (Railway and Render configs are included).

---

## Working on this repo

- Node 18+, CommonJS, one dependency (Express, web UI only). CLI `bin/blitzhash-launch-ready-check.js`; scanner and scoring in `src/`; web UI in `public/` + `src/server.js`.
- Test: `npm ci && npm test`. Tests use local fixtures; do not add tests that hit real sites. Keep the score weights in README and code in sync.
