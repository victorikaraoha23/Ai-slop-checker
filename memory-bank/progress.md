# Progress

## Done
- [x] Next.js + TypeScript scaffold (App Router), Vercel-ready config
- [x] Forensic specimen-lab design system (paper/ink/pink; globals/components/lab/result CSS)
- [x] HTML heuristic engine (`lib/analyze.ts`, ~28 detectors across framework/type/color/copy/layout/imagery/seo)
- [x] Client pixel analysis (`lib/image.ts`) — never leaves the browser
- [x] Canvas instrument + score badge (`lib/canvas.ts`)
- [x] 8-engine text ensemble (`lib/text/*`), calibrated 0–100 + heatmap + quick-score
- [x] Builder fingerprints (`lib/site/fingerprints.ts`, verified markers, confirmed/possible)
- [x] API: `/api/site`, `/api/text`, `/api/docs`, `/api/check`, `/api/roast`
- [x] Improvement Plan (`lib/recommend.ts`) — every finding mapped to a concrete, ranked fix + per-engine writing tips
- [x] Shared API layer (`lib/api.ts`) — standardized `{ ok, data }`/`{ ok, error }` envelope, validation, SSRF guard, rate limiting
- [x] Security headers in `next.config.mjs` (CSP, nosniff, frame-options, referrer-policy, permissions-policy, HSTS)
- [x] Tests: `tests/smoke.ts` (14) + `tests/api.test.ts` (19) + Playwright E2E (9)
- [x] Memory bank initialized (brief, product, system, tech, active, progress)

## In progress
- [ ] Vercel deploy (import repo in dashboard or run `vercel --prod`)

## Verified
- [x] `npm test` — 33/33 (14 unit + 19 API), no network
- [x] `npm run test:e2e` — 9/9 in Chromium
- [x] `npm run build` — green, all 5 API routes compiled
- [x] All endpoints return the standardized envelope; bad input → clean 400/429 with a user-safe message


## 2026-12-03 — Phase 2 Step 6 in progress
- Created dedicated Neon project ai-slop-checker (Free organization, aws-us-east-2, PostgreSQL 17).
- Created isolated production and preview branches; provisioned pooled application connection strings in Vercel without exposing them in source.
- Applied versioned schema for site_scans, site_scan_pages, and site_scan_events; added lease expiry for safe worker retries.
- Tested schema on temporary Neon branches, including insert/page-write/read/delete behavior, before applying migrations to production.
- Configured existing free Upstash QStash US East 1 region for signed production worker delivery, with a regional API URL, exponential retries, two-worker concurrency cap, six activations/minute, and signed failure callback. No plan upgrade or paid add-on.
- Added async scan creation, worker leases, page/report/event persistence, status polling, signed failure/cleanup endpoints, 30-day expiry, structured JSON lifecycle logs, and browser progress polling.
- Production and Preview database environment variables are set separately; Production has QStash credentials and canonical callback URL.
- Local verification after review fixes: 57 smoke/API checks, 10 crawler tests, 12 Playwright E2E tests (including 429 retry and resume), TypeScript, ESLint, npm audit (0 vulnerabilities), and production build all passed. Neon include_text insert/claim behavior was verified on Preview.
- Greptile review findings fixed: persist include_text for queued jobs; retry temporary status 429/5xx; retain scan IDs and expose Resume scan; correct the footer's storage disclosure.
- PR #8 remains open for user review. Not merged or deployed. Daily QStash cleanup schedule and a live production QStash worker test remain after merge/deploy.
