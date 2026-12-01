# Kalka Co. Media Consultancy — Release Readiness, Database Governance & Operational Runbook

**Phase:** 4 (Netlify Free Migration, Hosting Compatibility & Secure API Proxy Integration)

**Infrastructure Policy:** Strictly **₹0 / month** recurring subscription budget (Netlify Free 300-credit hard limit, Render Free backend, MongoDB Atlas M0; no Docker, Redis, paid monitoring, active billable providers, or artificial keepalive traffic).

**Safety Defaults Preserved:** `MEDIA_STORAGE_PROVIDER=disabled`, `MEDIA_PERMANENT_DELETE_ENABLED=false`, `RESUME_STORAGE_PROVIDER=disabled`, `EMAIL_ENABLED=false`.

> **Mocked vs Live Scope Notice:** Automated unit/API/component/contract/Playwright checks and local Node proxy simulations use synthetic data and mocked DB/provider/hosting collaborators. Live Netlify OpenNext builds, live Netlify Edge `/api/*` proxy header/cookie forwarding, live MongoDB Atlas behavior, hosted CI runners, live Google OAuth/cookies, real Render cold-start timing, and real external providers remain unexecuted and must be verified under their authorized phases. See [NETLIFY_MIGRATION_RUNBOOK.md](file:///c:/Users/harsh/Desktop/Kalka_Ready/docs/NETLIFY_MIGRATION_RUNBOOK.md) for the complete Netlify Free credit budget, hosted verification checklist, and rollback plan.

---

## 1. Approved Phase Roadmap (Subsequence Assignments)

- **Phase 1 — Website UI & UX Refinement:** Completed and merged (`8d70e97`).
- **Phase 2 — Backend & Admin Refinement:** Phase 2A–2I committed locally (`8366724`..`33dbf66`).
- **Phase 3 — Render Cold-Start Handling:** True `/api/health` readiness semantics (`200 ready` / `503 DATABASE_UNAVAILABLE`, `Cache-Control: no-store`, `{ maxTimeMS: 600 }` driver hint coalesced across concurrent/sequential waits via single-flight `inFlightDbPing` until underlying settlement, while acknowledging Node `Promise.race` stops HTTP wait cleanly without forcibly aborting an established hung socket), single-flight frontend availability coordinator per browser tab (`9s` probe timeout covering headers + bounded body read up to `64 KB`/`2 MB`, `90s` bounded startup window, `<=5s` backoff, active-consumer reference counting so passive `RootLayout` observer stays mounted while navigating away from unavailable routes cancels active polling, zero keepalive), accessible branded connecting banner, non-blocking public shell & episode-based one-shot `router.refresh()` (per recovery episode, never time-looping on persistent endpoint `503`s), Contact input preservation + unmount/cancel safety + unknown in-flight POST distinction without auto-replay, and Admin `502`/`503`/`504` vs `401`/`403` session resilience with unconditional post-recovery session revalidation (implemented locally; live Render cold-start & Netlify proxy behavior awaiting Phase 4/6 verification).
- **Phase 4 — Netlify Free Migration:** Verified Vercel Hobby commercial prohibition vs Netlify Free commercial eligibility (`300` monthly team-wide credits, hard pause on exhaustion, zero auto-recharge); added repository-root `netlify.toml` (`base = "frontend"`, `command = "npm run build"`, `publish = ".next"`, `ignore = 'test "$CONTEXT" != "production"'`, `NODE_VERSION = "22"`, fixed `/api/* -> https://kalka-backend.onrender.com/api/:splat` `status = 200`, `force = true`), unified browser/SSR API origin resolution (`frontend/lib/apiBase.ts`) with fail-closed `ServerApiConfigurationError` SSR propagation (`publicContent.ts`) and dot-segment traversal rejection, added coordinator error handling, added proxy/two-session tests & `NETLIFY_MIGRATION_RUNBOOK.md`, preserved `frontend/vercel.json`, and updated `.env.example` templates cleanly without mutating live hosting/DNS/OAuth. Live Netlify OpenNext build, hosted proxy headers/cookies, and Render cold-start timing remain pending authorized hosted deployment.
- **Phase 5 — Custom Domain, SEO & Analytics:** Client-approved domain DNS & TLS cutover, canonical URLs, `GOOGLE_CALLBACK_URL`, `sitemap.ts`, `robots.ts`, metadata, GA4 activation, and removal of obsolete `https://kalka.co` / `kalka-ten.vercel.app` / `kalka-backend.onrender.com` references.
- **Phase 6 — Production QA & Client Handover:** Real DB/index inspection, approved content migration, live OAuth & proxy cookie verification, explicitly authorized optional provider activation (Cloudinary / Resend / approved resume storage), client sign-off, and operational handover.

---

## 2. Database Index Inventory & Read-Only Production Inspection Procedure

Mongoose enables `autoIndex: true` and `autoCreate: true` by default unless disabled in connection options. **Never run unrestricted `syncIndexes()` against production databases.**

### Declared Schema Index Inventory

| Model | Index Specification | Purpose | Declared Status | Real Verification Required | Migration Risk |
|---|---|---|---|---|---|
| `Service`, `Industry`, `CaseStudy`, `Blog`, `Category`, `Client`, `News`, `TeamMember`, `Career` | `{ slug: 1 }` (`unique: true`, lowercase/trimmed) | URL routing & duplicate slug prevention | Schema-declared | Verify in Atlas before launch | Duplicate slugs trigger `E11000` until deduplicated |
| `Settings` | `{ singletonKey: 1 }` (`unique: true`, `partialFilterExpression: { singletonKey: 'global' }`) | Enforce at most one `singletonKey: 'global'` document | Schema-declared | Verify index & legacy docs missing `singletonKey` | Legacy docs missing `singletonKey` bypass partial filter unless migrated cleanly |
| `Office` | `{ isHeadquarters: 1 }` (`unique: true`, `partialFilterExpression: { isHeadquarters: true }`) | Enforce at most one primary Headquarters | Schema-declared | Verify index & confirm `<= 1` active HQ | Multiple legacy HQ docs fail index build until cleaned |
| `Office` | `{ displayOrder: 1 }`, `{ status: 1 }` | Public & admin ordered office listing | Schema-declared | Verify query indexes | Low |
| `User` | `{ googleId: 1 }` (`unique`), `{ email: 1 }` (`unique`, lowercase) | Prevent duplicate Google/email accounts | Schema-declared | Verify unique indexes & casing | Duplicate emails must be merged/removed before index build |
| `Lead` | `{ createdAt: -1, status: 1 }`, `{ email: 1, createdAt: -1 }` | Triage sorting & 60s duplicate check | Schema-declared | Verify query indexes | Low |
| `CareerApplication` | `{ applicationRef: 1 }` (`unique`), `{ careerId: 1, email: 1 }` (`unique`), `{ status: 1, archived: 1, createdAt: -1 }`, `{ careerId: 1, status: 1, createdAt: -1 }`, `{ createdAt: -1 }` | Unique refs, one application per candidate/job & HR filters | Schema-declared | Mandatory before enabling resume intake | Duplicate `(careerId, email)` rows break unique index creation |
| `MediaAsset` | `{ publicId: 1 }` (`unique`), `{ assetKey: 1 }` (`unique`, `partialFilterExpression: { assetKey: { $exists: true, $type: 'string' } }`), `{ checksumSha256: 1 }` (`unique`, `partialFilterExpression: { lifecycleStatus: 'uploading' }`), `{ lifecycleStatus: 1, createdAt: -1 }`, `{ category: 1, lifecycleStatus: 1, createdAt: -1 }`, `{ checksumSha256: 1, lifecycleStatus: 1 }` | Provider ID uniqueness, single in-flight SHA-256 upload & library queries | Schema-declared | Mandatory before enabling Cloudinary | Duplicate `publicId` or stale `uploading` rows break unique index creation |
| `sessions` (`connect-mongo`) | `{ expires: 1 }` (`expireAfterSeconds: 0` native TTL) | Automatic 14-day session cleanup | Driver-managed | Verify TTL index in `sessions` | Expired sessions accumulate until TTL index exists |

### Atlas M0 Free Backup / Export & Read-Only Index Inspection SOP

- **Atlas M0 Free Backup Reality:** MongoDB Atlas M0 Free shared clusters do **not** provide automated Continuous Cloud Backup / point-in-time automated snapshots. Before any migration or index operation on M0, capture a logical export via `mongodump --uri="..." --archive=... --gzip` (or per-collection `mongoexport`), recognizing that logical exports on M0 without oplog replay reflect best-effort point-in-read state during an administrative maintenance window rather than multi-collection point-in-time snapshots.
- **Replica-Set vs Standalone Transactions Note:** Atlas M0 Free runs as a 3-node replica set (supporting multi-document ACID transactions subject to Atlas M0 MQL/resource limits, while standalone local `mongod` instances do not support replica-set transactions). Current HQ swap/Settings controllers avoid requiring multi-document transactions, retaining safe error diagnostics (`HEADQUARTERS_SWAP_INCOMPLETE`) if sequential swap is interrupted.
- **Read-Only Atlas Index Inspection (Zero Writes):**
  ```js
  const collections = [
    'services', 'industries', 'casestudies', 'blogs', 'categories',
    'clients', 'news', 'teammembers', 'careers', 'careerapplications',
    'leads', 'mediaassets', 'offices', 'settings', 'users', 'sessions'
  ];
  collections.forEach((c) => {
    print(`=== ${c} ===`);
    printjson(db.getCollection(c).getIndexes());
  });
  print('Settings count:', db.settings.countDocuments());
  print('Legacy Settings without singletonKey:', db.settings.countDocuments({ singletonKey: { $exists: false } }));
  print('HQ count:', db.offices.countDocuments({ isHeadquarters: true }));
  ```

---

## 3. Approved CMS Content Source-to-Target Inventory & Safe Migration Procedure

### Source-to-Target Inventory (`9` Services, `10` Industries, `3` Insights, `8` Clients)

| Domain | Source Module (`frontend/lib/content/*` & `company.ts`) | Target Model & Seeder | Stable Slugs / Records | Discrepancies & Enrichment Rules | Confidentiality / Client Sign-off |
|---|---|---|---|---|---|
| Services (`9`) | [services.ts](file:///c:/Users/harsh/Desktop/Kalka_Ready/frontend/lib/content/services.ts) (`category`, `tagline`, `shortDescription`, `fullDescription`, 5–6 `capabilities`, 4 `process` steps `01`–`04`) | `Service` ([seeder.ts](file:///c:/Users/harsh/Desktop/Kalka_Ready/backend/src/utils/seeder.ts) `servicesData`) | `public-relations`, `media-relations`, `corporate-communications`, `reputation-management`, `thought-leadership`, `content-development`, `crisis-communications`, `brand-positioning`, `digital-communications` | `seeder.ts` holds shortened descriptions (3 capabilities/3 steps, omits `category`/`tagline`). Enrich only via approved migration preserving custom DB edits | Public approved copy |
| Industries (`10`) | [industries.ts](file:///c:/Users/harsh/Desktop/Kalka_Ready/frontend/lib/content/industries.ts) (`sectorTag`, `heroExcerpt`, `overview`, 4 `keyChallenges`, `strategicApproach`, `relevantServices`) | `Industry` (`seeder.ts` `officialIndustriesData`) | `real-estate`, `infrastructure`, `corporate-organizations`, `startups`, `hospitality`, `education`, `retail`, `healthcare`, `public-affairs`, `professional-services` | `seeder.ts` omits `sectorTag`, `heroExcerpt`, `keyChallenges`, `strategicApproach`. Do not overwrite live edits automatically | Public approved copy |
| Insights (`3`) | [insights.ts](file:///c:/Users/harsh/Desktop/Kalka_Ready/frontend/lib/content/insights.ts) (`title`, `subtitle`, `category`, `author`, `publishedDate`, `summary`, `pullQuote`, `tags`, `content`) | `Blog` (**not present in `seeder.ts`**) | `earned-authority-in-corporate-pr`, `commanding-narrative-first-60-minutes`, `esg-accountability-and-stakeholder-scrutiny` | Requires explicit reviewed import or Admin UI entry confirming publication dates/authors before go-live | Editorial copy; confirm publication dates |
| Clients (`8`) | [clients.ts](file:///c:/Users/harsh/Desktop/Kalka_Ready/frontend/lib/content/clients.ts) | `Client` (`seeder.ts` `officialClientsData`) | `keventers`, `ss-group`, `vvip-group`, `jiaara-jewellery`, `basic-alliance`, `bhaarat-wealth-group`, `caresy`, `the-chambers-of-bharat-chugh` | All 8 marked `approvalStatus: 'APPROVED'`; optional logos remain omitted (`logoAsset`/`logo` unset) unless client supplies assets | Non-approved clients remain hidden (`RESTRICTED`/`PENDING`) |
| Office (`1+`) & Settings (`1`) | [company.ts](file:///c:/Users/harsh/Desktop/Kalka_Ready/frontend/lib/config/company.ts) | `Office`, `Settings` | `Faridabad Headquarters`, global `Settings` (`singletonKey: 'global'`) | Insert-only default preserves customizations; legacy Settings migration & exact registered office street address remain pending verification | Confirm registered street address & legal copy |
| News, Case Studies, Awards, Team, Careers | Dynamic CMS modules | `News`, `CaseStudy`, `Award`, `TeamMember`, `Career` | None seeded | Zero fabricated records in `seeder.ts` | Client-supplied real records only |

### Dry-Run Safety & Execution Procedure

1. Take a logical `mongodump` export before any target database inspection/migration.
2. Run dry-run comparison (`--dry-run` connects with `{ autoIndex: false, autoCreate: false }`, enforces `assertSafeSeedEnvironment`, overrides all flags so zero writes/index builds run, and prints redacted `databaseTarget` + slug comparison):
   ```bash
   cd backend
   npx ts-node src/utils/seeder.ts --dry-run
   ```
   > **Note:** Real database hook/startup non-mutation against live MongoDB remains unverified locally (tested via mocked Mongoose spies in `securityHardening.test.ts`; run on loopback `mongod` before staging/production use).
3. Default seeding uses `$setOnInsert` (`insert-only`) so live customized CMS records are never overwritten; field enrichment (`--overwrite-existing`) requires written sign-off against exported pre-migration backups.

---

## 4. Native MongoDB Integration & Security Recovery SOPs

- **Loopback Integration Suite:** Execute [dbConstraintsAndConcurrency.test.ts](file:///c:/Users/harsh/Desktop/Kalka_Ready/backend/tests/integration/dbConstraintsAndConcurrency.test.ts) only against an isolated loopback `mongod`:
  ```powershell
  $env:NODE_ENV='test'; $env:MONGODB_TEST_URI='mongodb://127.0.0.1:27017'
  cd backend; npm run test:integration
  ```
- **`SUPER_ADMIN` Recovery & Allowlist Revocation SOP (Not Executed Locally):**
  1. Technical maintainer with infrastructure + Atlas credentials obtains written company leadership approval.
  2. Export `users` and `sessions` collections via `mongodump` before changes.
  3. Confirm a verified replacement admin is active (`active: true`, `role: 'SUPER_ADMIN'`) and listed in `ADMIN_ALLOWED_EMAILS`.
  4. Remove compromised email from `ADMIN_ALLOWED_EMAILS` in hosting env config and **restart/redeploy** Express (subsequent requests fail with `403 UNAUTHORIZED_ADMIN` + `kalka.sid` cleared; note already in-flight requests past `authenticate` complete).
  5. Update compromised DB user (`active: false`, `role: 'EDITOR'`) and purge sessions (`db.sessions.deleteMany({ session: /"<userId>"/ })`), then verify access is denied with the replacement admin verifying `/api/admin/users`. Keep pre-change `mongodump` for rollback.
- **Process & Lifecycle Boundaries (Safely Disabled / Mitigated):**
  - `EMAIL_ENABLED=false`: Invalid email env config isolates `EmailService` without crashing boot (`EMAIL_CONFIG_ERROR`), returning `INVALID_CONFIG` (`accepted: false`). Free-hosting restarts still lose in-flight process-local async notifications (no durable queue).
  - `RESUME_STORAGE_PROVIDER=disabled`: PDF structural validation is **not** malware scanning; failed mid-delete storage cleanups emit error logs only (not persisted DB orphan cleanup records).
  - `MEDIA_STORAGE_PROVIDER=disabled`, `MEDIA_PERMANENT_DELETE_ENABLED=false`: 30s reference-write lease race boundary retained safely behind disabled remote deletion (`503`).
  - `Lead` cross-document assignee race: `updateLead` checks `User.findById` active + `leads:manage` before atomic `Lead.findOneAndUpdate`; concurrent assignee deactivation remains possible across separate collections — resolve operationally by deactivating user (revoking session) + filtering/reassigning leads in `/admin/leads`.

---

## 5. Deployment Configuration & Obsolete Reference Inventory

Existing defaults containing `https://kalka.co`, `https://kalka-ten.vercel.app`, `https://kalka-backend.onrender.com`, or `frontend/vercel.json` (`backend/src/utils/origins.ts`, `backend/.env.example`, `render.yaml`, `frontend/vercel.json`, `frontend/app/layout.tsx`, `frontend/app/robots.ts`, `frontend/app/sitemap.ts`, `frontend/components/seo/JsonLd.tsx`, and page canonical/OG metadata) are intentionally preserved in Phase 4 local implementation until authorized **Phase 4 hosted cutover** (staging Netlify site configuration) and **Phase 5 (Custom Domain, SEO & Analytics)**.

| Variable | Local Dev | Staging Placeholder | Final Target | Assigned Phase |
|---|---|---|---|---|
| `INTERNAL_API_URL` | `http://localhost:5000/api` | `https://kalka-backend.onrender.com/api` | `https://<api-origin>/api` | Phase 4 / Phase 5 |
| `NEXT_PUBLIC_API_URL` | `http://localhost:5000/api` | Same-origin `/api` proxy | Same-origin `/api` proxy | Phase 4 |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` | `https://<approved-netlify-site>.netlify.app` | `https://<approved-domain>` | Phase 4 / Phase 5 |
| `CORS_ORIGIN`, `CORS_PREVIEW_ORIGINS`, `FRONTEND_URL` | `http://localhost:3000` | Explicit Netlify origin (`CORS_PREVIEW_ORIGINS` empty) | `https://<approved-domain>` | Phase 4 (Hosted) / Phase 5 |
| `GOOGLE_CALLBACK_URL` | `http://localhost:5000/api/auth/google/callback` | `https://<approved-netlify-site>.netlify.app/api/auth/google/callback` | `https://<approved-domain>/api/auth/google/callback` | Phase 4 (Hosted) / Phase 5 |

---

## 6. Reconciled Complete Production Blocker Register

| ID | Category / Module | Evidence & Current Control | Status | Required Action | Phase | Approval Required | Release Impact |
|---|---|---|---|---|---|---|---|
| `BLK-A01` | Core: Native MongoDB Integration | 5 tests unexecuted locally (`NO_MONGOD`); `integrationDbGuard.ts` verified | Awaiting real DB verification | Run `npm run test:integration` on loopback `mongod` including atomic Lead/Office/Settings/Media/Application tests | Phase 6 (Pre-launch) | Maintainer | **Whole-website launch blocker** |
| `BLK-A02` | Core: Actual Atlas Index Inspection | Schemas declare partial/unique indexes; live Atlas indexes uninspected; `syncIndexes()` blocked | Awaiting real DB verification | Run read-only `getIndexes()` inspection + logical `mongodump` export before any index creation | Phase 6 (Pre-launch) | Maintainer + Client | **Whole-website launch blocker** |
| `BLK-A03` | Core: Legacy Settings Canonical Selection | `getPublicSettings` & `getAdminSettings` both sort `{ updatedAt: -1, createdAt: 1 }` | Locally mitigated | Inspect production `settings` for missing `singletonKey` / duplicates & reconcile to 1 canonical doc | Phase 6 (Pre-launch) | Maintainer | **Whole-website launch blocker** |
| `BLK-A04` | Core: Approved CMS Content Migration & Preservation | Static content in `frontend/lib/content/*`; `--dry-run` added (`autoIndex: false`); `seeder.ts` insert-only | Locally mitigated / awaiting target | Obtain content enrichment sign-off (`Services`/`Industries`/`Insights`), run `--dry-run`, migrate insert-only | Phase 6 | Client | **Whole-website launch blocker** |
| `BLK-A05` | Core: Admin Roster, First Bootstrap & Recovery SOP | `ADMIN_ALLOWED_EMAILS` session revocation enforced (`auth.ts`); HTTP `SUPER_ADMIN` demote disabled (`409`) | Locally mitigated | Confirm final `ADMIN_ALLOWED_EMAILS`, execute controlled first `SUPER_ADMIN` bootstrap cleanly, validate recovery SOP | Phase 6 | Client + Maintainer | **Whole-website launch blocker** |
| `BLK-A06` | Core: Live Google OAuth, Cookies, Proxy, CORS & CSRF | Mocked MemoryStore session/CSRF tests pass; live HTTPS proxy cookies unverified | Locally verified | Verify end-to-end Google OAuth login, `kalka.sid` same-origin proxy transmission, `CORS_ORIGIN`, CSRF headers | Phase 4 / Phase 6 | Maintainer | **Whole-website launch blocker** |
| `BLK-A07` | Core: Hosted CI Execution | Local CI checks & Gitleaks `v8.24.2` pass; remote runner pending | Local CI validation | Push to remote CI and confirm passing `secret-hygiene`, `backend-ci`, `frontend-ci` workflows | Phase 6 (or pre-release) | Maintainer | **Launch gate** |
| `BLK-A08` | Core: Render Cold-Start Handling | Phase 3 readiness (`/api/health` `503`), single-flight coordinator (`9s`/`90s`), non-blocking banner, Contact preservation & Admin session distinction verified via mocked tests/E2E | Implemented locally; awaiting live Render check | Verify real Render Free ~15m spin-down / ~1m cold-start + same-origin proxy startup behavior in live staging/production | Phase 6 (Live Render QA) | Maintainer | **Live QA prerequisite** |
| `BLK-A09` | Core: Netlify Free Migration & Proxy | `netlify.toml` (incl. preview `ignore` guard), unified `/api` resolver, local proxy simulation & `NETLIFY_MIGRATION_RUNBOOK.md` added; `vercel.json` preserved as reference | Configured locally; awaiting hosted verification | Provision company Netlify Free site, confirm Render backend deployment-version compatibility (Phase 2/3 deployed before frontend cutover), confirm OpenNext build, verify live `/api/*` multi-`Set-Cookie`/`Location`/`26s`/streaming behavior, two-session cache isolation, preview UI disablement & build-hook ban | Phase 4 (Hosted) / Phase 6 | Client + Maintainer | **Whole-website launch blocker** |
| `BLK-A10` | Core: Canonical Domain, SEO, Analytics & `kalka.co` Cleanup | Hardcoded `https://kalka.co` fallbacks present in metadata/sitemap/robots | Later-phase requirement | Configure approved domain, DNS, TLS, canonical/sitemap/robots URLs, GA4, OAuth callbacks | Phase 5 | Client | **Whole-website launch blocker** |
| `BLK-A11` | Core: Client Legal & Mandatory Content Approval | Legal templates & `Faridabad, Haryana 121003` office require formal legal/address sign-off; optional Mission/Vision/social links/logos safely hidden | Awaiting client approval | Obtain written legal page & registered address approval (optional brand enrichments non-blocking if omitted by choice) | Phase 6 (Pre-cutover) | Client | **Whole-website launch blocker (legal/address)** |
| `BLK-B01` | Media Feature: Cloudinary Setup & Lifecycle Verification | `MEDIA_STORAGE_PROVIDER=disabled`; mocked contracts pass | Safely disabled | Provision company-controlled Cloudinary Free account, publish media privacy notice, verify real upload & indexes | Post-MVP / Optional | Client + Maintainer | **Optional disabled-feature blocker** |
| `BLK-B02` | Media Feature: Permanent Delete & 30s Reference-Lease Race | `MEDIA_PERMANENT_DELETE_ENABLED=false` (`503`); 30s lease race boundary cannot be closed under lock-free DB | Safely disabled | Keep `MEDIA_PERMANENT_DELETE_ENABLED=false` indefinitely unless manual maintenance deletion SOP approved | Post-MVP / Optional | Maintainer | **Optional disabled-feature blocker** |
| `BLK-C01` | Recruitment Feature: R2 Billing-Risk & Safe Provider Decision | `RESUME_STORAGE_PROVIDER=disabled`; streaming/concurrency bounds fixed locally | Safely disabled | Resolve Cloudflare R2 payment-method/billing-risk policy or select zero-cost safe storage before enabling | Post-MVP / Optional | Client | **Optional disabled-feature blocker** |
| `BLK-C02` | Recruitment Feature: Malware Scanning, Privacy, Retention & Orphan Cleanup | Structural PDF validation != AV scan; deletion failure diagnostic logged only (no persistent orphan queue) | Safely disabled | Establish privacy retention/deletion policy, malware/quarantine gate, orphan reconciliation, real concurrency tests | Post-MVP / Optional | Client + Maintainer | **Optional disabled-feature blocker** |
| `BLK-D01` | Email Feature: Resend Domain, Accepted-vs-Delivered & Durability | `EMAIL_ENABLED=false`; feature isolation (`parseEnvWithEmailIsolation`) prevents boot crash; Resend contracts mocked | Safely disabled | Set up company Resend Free + DNS verification, decide best-effort vs durable outbox tracking before enabling | Post-MVP / Optional | Client + Maintainer | **Optional disabled-feature blocker** |
| `BLK-E01` | Ops Limit: Persistent RootLayout / WhatsApp Settings Soft-Nav Freshness | `/contact` is `force-dynamic`; `RootLayout` ISR + Router Cache may serve stale Settings on soft navigation | Unresolved operational limitation (awaiting acceptance) | Obtain explicit client acceptance of hard-refresh boundary or evaluate future non-polling invalidation | Phase 6 | Client acceptance | Operational limitation |
| `BLK-E02` | Ops Limit: HQ Swap Partial Failure & Concurrent `SUPER_ADMIN` Bootstrap | Sequential HQ update warns `500 HEADQUARTERS_SWAP_INCOMPLETE`; initial empty-DB bootstrap lacks transaction lock | Locally mitigated | Follow controlled bootstrap before traffic and authorized HQ re-designation SOP on partial failure | Phase 6 | Maintainer | Multi-instance / Admin ops |
| `BLK-E03` | Ops Limit: Cross-Document Lead Assignee Deactivation Race | Active + role checked before atomic Lead write; concurrent user deactivation possible | Locally mitigated | Reassign affected leads via `/admin/leads` whenever deactivating an assignee account | Ongoing Ops | Maintainer | Minor admin limitation |
| `BLK-E04` | Ops Limit: In-Memory Rate Limiter, Proxy Trust & Process Restarts on Free Tier | `rateLimiter.ts`, `inFlightUploadCount`, `activeResumeDownloads` & async email tasks live in single-instance memory; `trust proxy = 1` sees outermost Render hop ahead of Netlify CDN unless verified | Single-instance operational limitation | Operate single Render Free web instance only; treat rate limits & async tasks as non-durable; inspect live Netlify->Render `X-Forwarded-For` / `True-Client-IP` headers in hosted QA before adjusting proxy trust | Phase 4 (Hosted) / Phase 6 | Maintainer | **Multi-instance / Proxy-chain blocker** |
| `BLK-E05` | Ops Limit: Netlify Free 300-Credit Hard Cap & Usage Exhaustion Pause | Netlify Free permits commercial use with `300` monthly credits (`15`/prod deploy, `20`/GB bandwidth, `2`/10k req, `10`/GB-hr compute) & hard pause on zero credits; zero auto-recharge allowed (`₹0/mo`) | Platform quota boundary (awaiting acceptance) | Follow zero-cost guardrails in `NETLIFY_MIGRATION_RUNBOOK.md`, disable untrusted Deploy Previews, monitor Netlify dashboard manually, and accept site-pause boundary on credit exhaustion | Phase 4 / Phase 6 | Client acceptance | Operational / Availability boundary |

---

## 7. Client & Operator Manual Prerequisite Checklist

| Action | Classification | Responsible Person | Phase | Cost / Billing Note | Approval Required |
|---|---|---|---|---|---|
| 1. Provision company-controlled Netlify Free account & reconfirm commercial-use terms / 300 team-wide credit cap (no card/auto-recharge) | Required for basic launch | Client + Maintainer | Phase 4 (Hosted) | ₹0 (Netlify Free) | Yes |
| 2. Connect approved branch cleanly, verify OpenNext build (`base = "frontend"`), disable Deploy Previews/Branch Deploys in UI & set Netlify frontend env vars (`NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_API_URL=/api`, `INTERNAL_API_URL`) | Required for basic launch | Maintainer | Phase 4 (Hosted) | ₹0 (`15` credits/prod deploy) | Yes |
| 3. Verify Render backend deployment-version compatibility (Phase 2/3 deployed), update `FRONTEND_URL` / `CORS_ORIGIN` / `GOOGLE_CALLBACK_URL`, inspect live Netlify->Render `req.ip` headers & test multi-`Set-Cookie` / two-session cache isolation | Required for basic launch | Client + Maintainer | Phase 4 (Hosted) | ₹0 | Yes |
| 4. Approve final `ADMIN_ALLOWED_EMAILS` roster, controlled first `SUPER_ADMIN` bootstrap & recovery SOP | Required for basic launch | Client + Maintainer | Phase 6 | ₹0 | Yes |
| 5. Formal legal review (Privacy/Terms/Cookie jurisdiction) & registered office street address confirmation | Required for basic launch | Client + Legal | Phase 6 | ₹0 | Yes |
| 6. Set up isolated loopback `mongod` & run native integration suite (`npm run test:integration`) | Required for basic launch | Maintainer | Phase 6 | ₹0 | No |
| 7. Take logical `mongodump` backup & run read-only Atlas `getIndexes()` inspection + legacy `settings` reconciliation | Required for basic launch | Maintainer + Client | Phase 6 | ₹0 | Yes |
| 8. Review & authorize controlled CMS content migration (`Services`, `Industries`, `Insights`, `Clients`) preserving live customizations | Required for basic launch | Client + Maintainer | Phase 6 | ₹0 | Yes |
| 9. Optional Mission/Vision text, official social links, client logos & News/Awards/Team editorial records | Optional content enhancement | Client | Phase 6+ | ₹0 | Yes |
| 10. Verify Phase 3 Render ~15m idle spin-down, wake-up & cold-start recovery on live Render + Netlify proxy | Required for basic launch | Maintainer | Phase 6 | ₹0 (Render + Netlify Free) | No |
| 11. Approve custom domain purchase, DNS/TLS, canonical URLs, SEO `sitemap`/`robots`, GA4 & update Google OAuth Console URIs | Required for canonical launch | Client + Maintainer | Phase 5 | Domain purchase separate; OAuth/GA4 ₹0 | Yes |
| 12. Final live OAuth/cookie/CSRF/cache QA & explicit client acceptance of operational boundaries (`RootLayout` cache, single-instance limits, `300`-credit pause risk) | Required for basic launch | Client + Maintainer | Phase 6 | ₹0 | Yes |
| 13. Opt-in post-MVP provider gates only if activated: (a) Cloudinary Free account + media policy (`MEDIA_PERMANENT_DELETE_ENABLED=false`), (b) Resend Free account + verified domain + outbox policy, (c) Cloudflare R2/storage billing-risk resolution + applicant privacy/retention & malware-scan policy | Required only for specific optional features | Client + Maintainer | Post-MVP / Opt-in | Free tiers subject to quotas/card policies | Explicit Client Sign-off |
