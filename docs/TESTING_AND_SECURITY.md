# Testing, Dependency Security & CI Verification Guide

This document describes the lightweight testing, dependency security, and Continuous Integration workflow established in **Phase 2H** for **Kalka Co. Media Consultancy**.

## 1. Environment Baseline

- **Node.js:** `22.x` (`v22.22.2` verified locally)
- **npm:** `10.x` (`10.9.7` verified locally)
- **Recurring Monthly Budget:** **₹0 / month**
  - Public media storage stays disabled by default (`MEDIA_STORAGE_PROVIDER=disabled`, `MEDIA_PERMANENT_DELETE_ENABLED=false`).
  - Transactional email stays disabled (`EMAIL_ENABLED=false`) and career resume remote storage stays disabled (`RESUME_STORAGE_PROVIDER=disabled`).
  - No Docker, Testcontainers, managed CI database clusters, or paid third-party SaaS services are used.

---

## 2. Reproducible Developer Verification Commands

### Backend (`backend/`)
- Typecheck: `npm run typecheck`
- Lint: `npm run lint`
- Unit & API regression suite (isolated from live DB & external providers): `npm test`
- Coverage report (V8 provider, threshold-gated `55/45/55/55`): `npm run test:coverage`
- Production TypeScript build: `npm run build`
- Full dependency vulnerability gate (runtime + dev, fails on high or critical advisories): `npm run audit:all` (`npm audit --audit-level=high`)
- Production dependency vulnerability gate (runtime visibility, fails on high or critical advisories): `npm run audit:prod` (`npm audit --omit=dev --audit-level=high`)
- Opt-in local MongoDB integration tests (requires local `mongod`): `npm run test:integration`

> **Windows Drive-Case Compatibility:** `backend/scripts/run-vitest.mjs` and `frontend/scripts/run-vitest.mjs` canonicalize the working directory via `fs.realpathSync.native(process.cwd())` so Vite 8 / Vitest 5 runs consistently across CMD, PowerShell, and POSIX CI runners regardless of drive-letter casing.

### Frontend (`frontend/`)
- Typecheck: `npm run typecheck`
- Lint: `npm run lint`
- Component tests (Vitest + React Testing Library + jsdom): `npm run test:components`
- Targeted component coverage report (V8 provider): `npm run test:components:coverage`
- SSR & API Adapter Contract Harnesses (`verify-public-cms.tsx`, `verify-media-assets.tsx`, `verify-admin-operations.tsx`): `npm run test:contracts`
- Production build (`73` App Router routes including `/_not-found`; `43` static prerendered pages): `npm run build`
- Lightweight Chromium Playwright E2E suite (starts local mock API server on `127.0.0.1:5000` and built Next server on `127.0.0.1:3000`, blocking external network calls): `npm run test:e2e`
- Full dependency vulnerability gate (runtime + dev, fails on high or critical advisories): `npm run audit:all` (`npm audit --audit-level=high`)
- Production dependency vulnerability gate (runtime visibility, fails on high or critical advisories): `npm run audit:prod` (`npm audit --omit=dev --audit-level=high`)

> **Isolated Verification Builds & E2E Execution:** Before running `npm run test:e2e` on a fresh machine, ensure Playwright Chromium is installed (`npx playwright install chromium`) and run a process-scoped loopback verification build without editing `frontend/.env.local`:
> - **PowerShell:** `$env:NEXT_PUBLIC_API_URL='http://localhost:5000/api'; $env:INTERNAL_API_URL='http://127.0.0.1:5000/api'; npm run build`
> - **bash / sh:** `NEXT_PUBLIC_API_URL=http://localhost:5000/api INTERNAL_API_URL=http://127.0.0.1:5000/api npm run build`
>
> Note that `/contact` uses `force-dynamic` Settings retrieval while persistent root-layout Settings / Floating WhatsApp use revalidated ISR caching (`getPublicSettingsForLayout`); exact ISR propagation latency (such as a 30–60s freshness guarantee) remains unverified against a multi-request production cache lifecycle.

---

## 3. Real MongoDB Integration Test Guardrails

`backend/tests/integration/dbConstraintsAndConcurrency.test.ts` uses `backend/vitest.integration.config.mts` so ordinary `npm test` never attempts a live database connection.

Strict fail-closed safety guards enforced in `backend/tests/helpers/integrationDbGuard.ts` (unit-tested in `backend/tests/integrationGuard.test.ts`):
1. `NODE_ENV` MUST equal `'test'`.
2. `MONGODB_TEST_URI` MUST be set explicitly; the suite **never** falls back to `MONGODB_URI`.
3. Only single-host `mongodb://` URIs targeting strict loopback hosts (`127.0.0.1`, `localhost`, `::1`) are allowed; `mongodb+srv://`, remote hosts, multi-host seed lists, `replicaSet=`, and `tls=true`/`ssl=true` are blocked.
4. Forbidden ordinary/production database names (`admin`, `local`, `config`, `test`, `kalka*`, `*prod*`, `*live*`) are rejected before connecting.
5. Each run generates an isolated ephemeral database (`kalka_int_test_<pid>_<timestamp>_<rand>`) and verifies exact live connection identity (`assertSafeConnectedTestDb`) before `dropDatabase()`.
6. If `MONGODB_TEST_URI` is unset or local `mongod` is unavailable, `npm run test:integration` fails explicitly rather than silently passing.
7. **Production Index Policy:** Never run unrestricted `syncIndexes()` against live production databases. Verify production indexes via read-only `getIndexes()` inspection plus controlled migration planning with backup and rollback safeguards.

---

## 4. Dependency Security Status

- **Backend (`0` vulnerabilities across full & `--omit=dev` audits):**
  - Migrated `zod` cleanly to `^4.6.7`, resolving high-severity DoS advisory `GHSA-mrhx-c7xc-m3w5` (`<4.6.6`).
  - Remediated Express transitive advisories (`proxy-addr`, `body-parser`, `qs`), updated `mongoose`, and upgraded dev tooling (`vitest@^5.1.2`, `@vitest/coverage-v8@^5.1.2`, `@typescript-eslint/*`, `vite`).
- **Frontend (`0` vulnerabilities across full & `--omit=dev` audits):**
  - Updated `next` & `eslint-config-next` within v15 (`15.5.25 -> 15.5.29`), resolved `sharp` / `source-map-js` / transitive dev advisories, and installed Vitest + React Testing Library + Playwright Chromium tooling cleanly.
- **Blocking Audit Enforcement:** Both `backend` and `frontend` enforce `npm run audit:all` (full runtime + dev tree) and `npm run audit:prod` (runtime visibility) at `--audit-level=high` as mandatory blocking gates in CI without `continue-on-error` or `|| true`.

---

## 5. GitHub Actions CI, Secret Hygiene & Known Limitations

- **CI Workflow (`.github/workflows/ci.yml`):**
  - Read-only `permissions: { contents: read }`, `persist-credentials: false`, explicit `timeout-minutes` per job, concurrency cancellation, SHA-pinned GitHub Actions (`actions/checkout`, `actions/setup-node`, `actions/upload-artifact`), SHA-256-verified Gitleaks `v8.24.2` CLI scan, both `npm run audit:all` and `npm run audit:prod` gates, and zero Docker/containers or auto-deploy steps.
- **Secret Detection (`.gitleaks.toml`):**
  - Extends default Gitleaks rules (`[extend] useDefault = true`) across **all** tracked code, test suites, Vitest configs, contract harnesses, mock servers, workflows, and `.env.example` files, excluding only local generated build/cache directories (`node_modules/`, `frontend/.next/`, `backend/dist/`, `coverage/`, Playwright outputs).
  - Scopes the synthetic Resend `Idempotency-Key` exemption strictly via `[[rules.allowlists]]` on `generic-api-key` bound by `condition = "AND"`, file path `backend[/\\]tests[/\\]email\.test\.ts$`, and `regexTarget = "secret"` matching only the four exact synthetic test strings (`lead-visitor-123`, `lead-429-idempotent`, `lead-exhaust-503`, `lead-429-long-wait`).
  - Verified across five scenarios: (A) clean Git history scan, (B) clean working-tree copy scan, (C) real/synthetic secret injection in `backend/tests/email.test.ts` fails, (D) same-line `generic-api-key` secret alongside `lead-visitor-123` fails, and (E) identical `lead-*` key strings placed outside `backend/tests/email.test.ts` fail.
  - Never commit `.env`, `.env.local`, OAuth client secrets, session secrets, or provider credentials.
- **Pending Environment-Dependent Verification:**
  - Native MongoDB integration suite (`dbConstraintsAndConcurrency.test.ts`, 5 model/index/concurrency tests) remains unexecuted locally due to unavailable local `mongod` and remains a production prerequisite alongside Atlas index inspection, live OAuth/cookies, hosting proxy/CORS/CSRF, and remote GitHub Actions CI execution upon remote push.
