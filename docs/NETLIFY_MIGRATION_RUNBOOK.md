# Kalka Co. Media Consultancy — Netlify Free Migration & Operations Runbook

> **Execution Scope Notice:** This runbook prepares the Kalka Co. Next.js frontend (`frontend/`) for migration from Vercel Hobby to Netlify Free while keeping the Express backend on Render (`https://kalka-backend.onrender.com`) and database on MongoDB Atlas. **No Netlify account, Netlify site, live DNS record, OAuth console setting, or production deployment has been created or modified during Phase 4 local implementation.** Live Netlify hosted verification remains separately authorized.

---

## 1. Hosting Eligibility & Current Credit-Based Plan Findings

### Commercial Eligibility (`Vercel Hobby` vs `Netlify Free`)
- **Vercel Hobby (`vercel.com/legal/terms`, `vercel.com/docs/plans/hobby`):** Strictly restricted to personal, non-commercial use; company websites and commercial business representation violate Vercel Hobby terms and require Vercel Pro (\$20+/month), breaching Kalka Co.'s **₹0/month** budget.
- **Netlify Free (`netlify.com/pricing/`, `docs.netlify.com/.../credit-based-pricing-plans/`):** Permits commercial projects under a unified **300 monthly credits** allowance at **\$0/month** (`₹0/month`) with **hard usage limits** and **no credit card / auto-recharge** option. Includes custom domains and automated SSL/TLS.
- **Exhaustion Consequence & Team Pooling:** Netlify credits are pooled at the **team/account level** across all sites on that account (not isolated per site). Because Netlify Free enforces a hard monthly limit with zero credit card or auto-recharge, exhausting `300` credits automatically **pauses all projects/sites on the team** (`"Site not available"`) and blocks deployments until the next monthly billing cycle or a manual upgrade. Rolling back to a prior production deploy consumes **0 credits**. Unlimited availability is **never** guaranteed under Free tiers.

### Verified Credit Rates (`docs.netlify.com/.../how-credits-work/`)

| Usage Meter | Official Rate | Kalka Co. Applicability |
|---|---|---|
| Production Deploys | `15 credits` each | Triggered by production deploys (rollbacks cost `0 credits`; build minutes not metered separately) |
| Deploy Previews / Branch Deploys | `0 credits` | Exempt from deploy fee, though live preview traffic still consumes bandwidth/requests/compute if enabled (`ignore` guard + UI toggle keep disabled) |
| Bandwidth | `20 credits` per GB | Web egress HTML/JS/CSS, `/_next/static`, Netlify Image CDN output, and `/api/*` proxied egress |
| Web Requests | `2 credits` per 10,000 requests | Incoming HTTP traffic (SSR, static assets, redirects, `/api/*` proxy calls, readiness probes) |
| Compute (Serverless / Functions) | `10 credits` per GB-hour | OpenNext SSR compute (`Compute GB-hours = allocated memory in GB × total execution time in seconds / 3600` across `34 ƒ` dynamic routes + `RootLayout` ISR; cold-start waits increase duration) |
| Netlify Forms | `0 credits` | Unused (`POST /api/contact` stays on Express + MongoDB) |

### Realistic Monthly Usage Scenarios (Measured Local Assets + Conservative Cold-Start Modeling)

*Measured local baseline (not live Netlify billing telemetry):* `frontend/public/assets` holds **`31` files totaling `51,024,783` bytes (`48.66 MiB`)**—including raw unoptimized originals such as `hero.webp` (`1.81 MB`), `about.webp` (`1.95 MB`), `strategic-approach.webp` (`1.73 MB`), `og-default.jpg` (`1.81 MB`), and sector cards (`1.96–2.69 MB`)—while `frontend/.next/static` holds **`120` files totaling `2,209,373` bytes (`~2.11 MiB`)** (`103 kB` shared First Load JS + `~70–87 kB` route chunks). Netlify Image CDN (`next/image`) resizes/re-encodes local images into smaller AVIF/WebP derivatives cached at edge, and browser caching cuts repeat transfers, **yet first-time visitors on image-rich pages still transfer substantially more than `250 KB`**. Compute usage follows Netlify's `GB-hour` billing unit (`allocated memory in GB × total execution time in seconds / 3600`), where Render cold starts holding SSR `fetch()` up to `8s` (`PUBLIC_FETCH_TIMEOUT_MS`), uncached bot crawls, admin refreshes, and readiness checks add to OpenNext SSR duration. Exact provider function memory allocation, hosted execution duration, and billing rounding remain unverified locally pending live deployment.

| Usage Category | Official Rate | Expected (`1,000` visits/mo, `2` prod deploys, `~500 KB/visit` avg) | Conservative (`1,500` cold-cache-heavy visits/mo, `3` prod deploys, `~1.0 MB/visit` avg + cold-start SSR) | High (`10,000` visits/mo, `4` prod deploys, `~800 KB/visit` avg + SSR) |
|---|---|---|---|---|
| Production Deploys | `15 / deploy` | `30` (`2` deploys) | `45` (`3` deploys) | `60` (`4` deploys) |
| Bandwidth (Est.) | `20 / GB` | `~10` (`~0.5 GB`) | `~30` (`~1.5 GB`) | `~160` (`~8.0 GB`) |
| Web Requests (Est.) | `2 / 10k req` | `~0.4` (`~20k` req) | `~0.6` (`~30k` req) | `~4` (`~200k` req) |
| Compute (OpenNext SSR) | `10 / GB-hr` | `~5` (`~0.5 GB-hr`) | `~15` (`~1.5 GB-hr` w/ cold waits) | `~45` (`~4.5 GB-hr`) |
| **Estimated Total Credits** | **300 / mo hard cap** | **~45.4 credits** (~`254.6` margin) | **~90.6 credits** (~`209.4` margin) | **~269 credits** (~`31` margin; easily exceeds `300` on spikes/cold waits) |

> Keep a strict operational safety margin (investigate usage trends if monthly burn approaches `~60%` / `180` credits via manual weekly/monthly Netlify dashboard inspection—zero paid monitoring). Heavy image-rich bursts, uncached bots, or frequent redeploys under High traffic will exhaust `300` credits and pause all team sites.

---

## 2. Architecture, Proxy & Compatibility Design

- **Configuration File ([netlify.toml](file:///c:/Users/harsh/Desktop/Kalka_Ready/netlify.toml)):** Placed at the repository root with `base = "frontend"`, `command = "npm run build"`, `publish = ".next"` (resolved relative to `base`), and `NODE_VERSION = "22"`. Netlify automatically selects its current OpenNext-based Next.js runtime adapter (`@netlify/plugin-nextjs`) for Next.js `15.5.29` without adding obsolete adapters or disabling dynamic App Router rendering.
- **Same-Origin API Proxy (`[[redirects]]`):**
  ```toml
  [[redirects]]
    from = "/api/*"
    to = "https://kalka-backend.onrender.com/api/:splat"
    status = 200
    force = true
  ```
  - Targets a single fixed, literal HTTPS origin (`zero` open proxy or query-driven upstream selection).
  - `frontend/app/` defines **zero** `/api/*` Route Handlers, so `force = true` cannot shadow any Next.js API route.
  - Preserves existing `frontend/vercel.json` cleanly as a pre-cutover technical reference (note continued commercial use on Vercel Hobby is not compliant; see Rollback Strategy below).
- **API Origin Separation ([frontend/lib/apiBase.ts](file:///c:/Users/harsh/Desktop/Kalka_Ready/frontend/lib/apiBase.ts)):**
  - Browser clients (`apiClient`, `fetchSystemHealth`, `auth.ts`, `leads.ts`, `careerApplications.ts`, `mediaAssets.ts`, and `backendAvailabilityCoordinator`) share `getApiBaseUrl()` + `resolveApiUrl()`. Hosted non-local browsers always use relative `/api`, preventing direct cross-origin proxy bypasses and duplicate `/api/api` paths.
  - Server-side rendering (`INTERNAL_API_URL`) enforces an explicit absolute `http(s)` backend URL and rejects relative `/api` paths to prevent recursive SSR requests.
- **Upload, Download & Proxy Bounds vs Verified Platform Limits:**
  - **Confirmed (`docs.netlify.com`):** External HTTP proxy rewrites (`status = 200`) enforce a **26-second** gateway timeout (`docs.netlify.com/.../rewrites-proxies/`), incoming requests hitting Netlify CDN (including redirect rewrites/proxies and Netlify Forms) enforce a hard **8 MB** request body size limit, query strings and status/header passthrough preserve upstream responses (`[[headers]]`/`_headers` rules do not alter proxied responses), and `[[redirects]]` rules are global across contexts.
  - **Fits Confirmed Limits:** Existing upload bounds (`5 MiB` public image + `512 KiB` multipart = `5.5 MiB`, and `5 MiB` PDF resume upload) sit under `8 MB`, while Phase 3 frontend readiness/API timeouts (`9s` health, `12s` GET, `15s` mutation) sit well inside `26s`.
  - **Unverified on Live External Proxy (Must Test Before Enabling Optional Providers):** Serverless Function payload limits (`6 MB` buffered / `20 MB` streaming) apply strictly to Netlify Functions and are **not** guaranteed identically for external `status=200` proxy rewrites. Therefore, large `~5–10 MiB` PDF download delivery (`MAX_RESUME_DOWNLOAD_BYTES`), multi-`Set-Cookie` preservation on `302` OAuth callbacks, response streaming/buffering, two-hop forwarding headers (`X-Forwarded-For` / `True-Client-IP`), and Cloudinary upload (`25s` timeout vs `26s` proxy cap—insufficient `1s` real-world margin once multipart/DB overhead is included) remain **unverified pending live hosted Netlify tests**. Both optional providers stay `disabled`.
- **Netlify Image CDN (`next/image`):** Local `/assets/*` images use Next.js `<Image>` via OpenNext/Netlify Image CDN automatically; external Cloudinary image URLs in `Gallery.tsx` / `IndustryCard.tsx` already set `unoptimized` on `http(s)` sources without widening remote image domain allowlists. Image CDN delivery counts toward Netlify bandwidth and web request credits.
- **Route Preservation & Cache Behaviour:** Retains the exact `73` route inventory (`39 ○` static entries, `34 ƒ` dynamic SSR entries; `43` static build steps). Notice `/admin/*` non-param routes are static client-hydrated shells containing **zero** embedded confidential records, leads, or admin identities—all admin data requires runtime authenticated `/api/*` calls emitting `Cache-Control: private, no-store`. `RootLayout` Settings (`revalidate: 30`) configures Next.js revalidation policy rather than guaranteeing global multi-POP/soft-navigation instant freshness (`BLK-E01`).
- **Proxy Trust & Rate Limiting Assessment (`Express` on Render behind Netlify):**
  - Traffic flows `Browser -> Netlify CDN Proxy -> Render Cloudflare Proxy -> Express (app.set('trust proxy', 1))`.
  - With numeric `trust proxy = 1`, Express inspects `X-Forwarded-For` right-to-left and trusts only the immediate Render proxy hop. Depending on whether Render remains directly reachable or how Netlify appends client IPs, proxied traffic may see Netlify's edge IP in `req.ip` (risking shared rate-limit contention across visitors—e.g., `apiLimiter` `100`/15m including `/api/health` bursts, `contactSubmissionLimiter` `10`/15m, `careerApplicationLimiter` `5`/15m), whereas blindly raising `trust proxy` to `true` or `2` would allow `X-Forwarded-For` spoofing on direct-to-Render requests. Retain `trust proxy = 1` until controlled hosted header inspection confirms actual forwarding headers.
- **Preview, Branch & Build-Hook Isolation (`Task 4-R18` / `Task 4-C3` Defense-in-Depth):**
  - Because `netlify.toml` `[[redirects]]` rules are global across contexts, `netlify.toml` enforces `[build] ignore = 'test "$CONTEXT" != "production"'` (`production` → exit `1` build allowed; `deploy-preview`, `branch-deploy`, unset, or other non-production contexts → exit `0` build cancelled at zero credits).
  - **Mandatory Build-Hook Limitation (`docs.netlify.com/.../ignore-builds/`):** Netlify's `[build].ignore` command **does not cancel builds triggered by incoming Build Hooks**, regardless of the script's exit code. Therefore, operators **must not create or leave enabled any unapproved Build Hooks**, and **must** disable Deploy Previews and Branch Deploys in Netlify Site Configuration before connecting GitHub unless an isolated staging backend is separately provisioned.

---

## 3. Environment Configuration Matrix (Zero Secrets)

| Variable | Side / Visibility | Local Development | Automated Tests / Isolated Build | Future Hosted Netlify (`staging` placeholder) | Future Phase 5 Canonical Domain |
|---|---|---|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | Frontend Public | `http://localhost:3000` | `http://localhost:3000` | `https://<approved-netlify-site>.netlify.app` | `https://<approved-domain>` |
| `NEXT_PUBLIC_API_URL` | Frontend Public | `http://localhost:5000/api` | `http://localhost:5000/api` | `/api` | `/api` |
| `INTERNAL_API_URL` | Frontend Server Only | `http://localhost:5000/api` | `http://127.0.0.1:5000/api` | `https://kalka-backend.onrender.com/api` | `https://<approved-api-origin>/api` |
| `NEXT_PUBLIC_GA_ID` | Frontend Public | *(empty)* | *(empty)* | *(empty until Phase 5)* | `G-XXXXXXXXXX` *(upon approval)* |
| `FRONTEND_URL` | Backend Server Only | `http://localhost:3000` | `http://localhost:3000` | `https://<approved-netlify-site>.netlify.app` | `https://<approved-domain>` |
| `CORS_ORIGIN` | Backend Server Only | `http://localhost:3000` | Explicit synthetic origins | `https://<approved-netlify-site>.netlify.app` | `https://<approved-domain>` |
| `CORS_PREVIEW_ORIGINS` | Backend Server Only | *(empty)* | *(empty)* | *(keep empty unless isolated staging exists)* | *(empty)* |
| `GOOGLE_CALLBACK_URL` | Backend Server Only | `http://localhost:5000/api/auth/google/callback` | Mocked OAuth test callback | `https://<approved-netlify-site>.netlify.app/api/auth/google/callback` | `https://<approved-domain>/api/auth/google/callback` |
| `MEDIA_STORAGE_PROVIDER` / `RESUME_STORAGE_PROVIDER` / `EMAIL_ENABLED` | Backend Server Only | `disabled` / `disabled` / `false` | `disabled` / `disabled` / `false` | `disabled` / `disabled` / `false` | Activated only on separate explicit approval |

---

## 4. Production Deployment Ordering & Preparation Runbook (Do Not Execute Until Authorized)

### Mandatory 10-Step Authorization Gate Sequence & Auto-Deploy Safeguards
1. **Phase 4 Local Commit:** Complete local security/compatibility checks and create the controlled Phase 4 local commit on `phase-4/netlify-free-migration`.
2. **Inspect Existing Hosting Auto-Deploy Settings:** Before pushing or connecting branches, inspect live Render (`render.yaml` declares `autoDeploy: false`, verify dashboard state) and legacy Vercel dashboard auto-deploy settings to prevent premature unverified rebuilds.
3. **Authorized Remote Branch Push:** Push approved commits only when explicitly authorized.
4. **Hosted GitHub Actions CI:** Verify `secret-hygiene`, `backend-ci`, and `frontend-ci` pass cleanly on remote runners.
5. **Database, Startup-Index & Backend Prerequisites:** Capture logical `mongodump` backup, inspect live Atlas indexes (`getIndexes()`, zero `syncIndexes()`), verify `ADMIN_ALLOWED_EMAILS`, and confirm `disabled`/`false` safety flags.
6. **Compatible Render Backend Deploy:** Confirm/deploy the Phase 2/3 Render backend contract (`/api/health` `503` readiness, cookie/CSRF/auth rules, startup DB/index safety) **before** cutting over any Netlify frontend traffic.
7. **Netlify Site Provisioning & Preview/Build-Hook Lockdown:** Provision company Netlify Free site, confirm `300`-credit cap with no card/auto-recharge, disable Deploy Previews & Branch Deploys in UI, verify zero active Build Hooks (`ignore` does **not** stop build hooks), and set the non-secret frontend variables.
8. **Hosted Proxy, Auth & Resilience Checks:** Execute Section 5 Hosted Verification Checklist (including OAuth multi-`Set-Cookie`/`Location`, two-session `Cache-Control: private, no-store` isolation, forwarding-header `req.ip` inspection, and live Render cold-start timing).
9. **Canonical Domain, SEO & Analytics Cutover (Phase 5):** Apply approved domain DNS/TLS, canonical URLs, `sitemap`/`robots`, `GOOGLE_CALLBACK_URL`, and optional GA4 upon separate authorization.
10. **Final Production QA & Client Sign-Off (Phase 6):** Complete client/legal/content approvals, opt-in post-MVP provider gates (if authorized), and final launch handover.

- **Auto-Deploy & Build-Hook Prohibition:** Connecting GitHub in Netlify immediately triggers an initial production build unless paused/cancelled, and Netlify build hooks bypass `[build].ignore` unconditionally. Pre-lock Deploy Previews/Branch Deploys in Site Configuration immediately upon creation and keep Build Hooks disabled.

- **Step A — Account & Ownership:** Confirm company-controlled Netlify Free account (`₹0/month`), commercial-use terms compliance, 300 monthly team-wide credit hard limit with zero payment method / auto-recharge configured, MFA / access recovery enabled.
- **Step B — Repository & Backend Preparation:** Confirm exact approved release commit, passing CI workflows, clean Gitleaks scan, and zero tracked `.env*` files. Verify live Render backend runs Phase 2/3 code (`auth`, `health` `503` readiness, safety defaults `disabled`/`false`, Atlas index readiness/backup) **before** routing Netlify frontend traffic to it.
- **Step C — Netlify Site Configuration:** Import repository; verify Netlify reads root `netlify.toml` (`base = "frontend"`, `command = "npm run build"`, `publish = ".next"`, `ignore = 'test "$CONTEXT" != "production"'`, `NODE_VERSION = "22"`); confirm automatic OpenNext adapter detection; disable Deploy Previews & Branch Deploys in UI and keep Build Hooks absent as defense-in-depth; configure only the 3 non-secret frontend variables (`NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_API_URL=/api`, `INTERNAL_API_URL=https://kalka-backend.onrender.com/api`) plus `NEXT_PUBLIC_GA_ID=` (empty until Phase 5), without copying backend secrets.
- **Step D — Backend Compatibility Updates (Upon Cutover Authorization):** Set `FRONTEND_URL=https://<approved-netlify-site>.netlify.app`, `CORS_ORIGIN=https://<approved-netlify-site>.netlify.app`, `GOOGLE_CALLBACK_URL=https://<approved-netlify-site>.netlify.app/api/auth/google/callback`, add exact callback URI in Google Cloud Console (never wildcards), verify `ADMIN_ALLOWED_EMAILS` roster, retain `trust proxy = 1` until live headers are audited.
- **Step E — Initial Hosted Verification:** Execute Section 5 Hosted Verification Checklist using synthetic non-destructive inputs in an approved isolated test setup (never mutate live business records or test destructive ops without sign-off).
- **Step F — Activation Decision:** A temporary `.netlify.app` hostname is **not** the final canonical domain. Require written approval before Phase 5 custom domain/DNS/analytics cutover, real applicant intake, email activation, or media storage activation.

---

## 5. Hosted Verification Checklist (Pending Live Netlify Execution)

- [ ] **Build & Adapter:** Confirm exact commit SHA deployed, `base = "frontend"`, Node `22.x`, OpenNext adapter applied, zero unexpected custom functions, no public source exposure, zero secrets in JS bundles.
- [ ] **Proxy Routing & Headers:** Verify `/api/health`, `/api/services`, `/api/news?page=1&limit=5`, `POST /api/contact`, `401`/`403`/`409`/`429`/`503` passthrough, and `26s` upstream timeout handling.
- [ ] **OAuth & Multiple `Set-Cookie` Passthrough:** Verify `/api/auth/google` sets `kalka.oauth_nonce` (`SameSite=Lax`, `Path=/api/auth`, host-only) and `Location` to Google; verify `/api/auth/google/callback` preserves `?code=&state=`, forwards cookies, clears `kalka.oauth_nonce`, emits regenerated `kalka.sid` (`HttpOnly`, `Secure`, `Path=/`), redirects cleanly to `/admin`, and completes authenticated `/api/auth/me` & `/api/auth/logout`.
- [ ] **Two-Session Cache & Security Isolation:** Test active `SUPER_ADMIN` Session A vs unauthenticated/restricted Session B in separate browsers; verify `Cache-Control: private, no-store` is preserved end-to-end across CDN/proxy and CSRF rejects missing/untrusted `Origin` or `Referer`.
- [ ] **Proxy Trust & Rate Limiting:** Inspect actual `req.ip` / forwarding headers seen by Render Express behind Netlify proxy before deciding whether IP rate limiting requires edge-header adjustment.
- [ ] **Live Render Cold Start:** Execute one controlled ~15-minute idle spin-down + wake-up check verifying non-blocking public shell, `9s`/`90s` bounded recovery, zero post-ready keepalive, Contact preservation (`0` duplicate POSTs), and Admin warm-up recovery.
- [ ] **Usage & Credits:** Confirm Free plan dashboard shows 300 credits, zero attached card/auto-recharge, and expected per-deploy/request credit draw.

---

## 6. Migration Rollback & Zero-Cost Operating Guardrails

| Failure Scenario | Recovery / Mitigation Strategy |
|---|---|
| Netlify build or OpenNext adapter fails | Hold cutover; retain approved source commit (`1644137` / Phase 4 SHA) and diagnose locally without altering live DNS/OAuth |
| External `/api/*` proxy drops cookies, breaks OAuth `Location`, or times out | Halt administrative cutover; investigate live `Set-Cookie` / `Location` handling via Netlify header diagnostics before accepting admin logins |
| Private responses show shared CDN caching | Immediately revoke active admin sessions, set routes offline or block public activation until `Cache-Control: private, no-store` passthrough is verified |
| OAuth / domain / deployment failure | Preserve verified source checkpoint (`1644137` / Phase 4 SHA), prevent production activation, fix configuration cleanly, rebuild, and reverify on compliant hosting. Restoring `FRONTEND_URL`, `CORS_ORIGIN`, `GOOGLE_CALLBACK_URL`, OAuth Console URIs, MongoDB sessions/data, and DNS requires **separate explicit operator recovery steps** (`vercel.json` stays as a pre-cutover reference only—Vercel Hobby is **not** an approved commercial fallback) |
| Credit limit approaches 300/month exhaustion | Pause unnecessary production deploys (`15` credits each), keep Deploy Previews disabled, rely on static/ISR pages and bounded probes; **never** auto-upgrade or enable auto-recharge on `₹0/month` budget |
| Free-plan credits reach `0` (site paused) | Follow Netlify billing cycle reset recovery or separately authorized plan review; document site pause risk honestly |
