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

## Current status — 2026-12-06
- Production application is deployed at https://ai-slop-checker-five.vercel.app/.
- Phase 3 — Error Management and Recovery — merged to main.
- Phase 4.1 — shared bounded API stream parsing and streamed-body size regression coverage — merged to main.
- Phase 4.2 — dependency, repository, and source-level maintainability audit — merged and complete (PRs #22–#27).
- Phase 4.3 — module boundaries and shared architecture — in progress; PR #28 extracted shared scan contracts and optional AI narrative generation, PR #29 extracted rate limiting, PR #30 separated browser-rendering utilities from static HTML crawling lifecycle orchestration, and the next focused extraction isolates bounded API payload parsing.
- Production deployment and production configuration changes require explicit user authorization.

## Initial scaffold verification (historical)
- [x] `npm test` — 33/33 (14 unit + 19 API), no network
- [x] `npm run test:e2e` — 9/9 in Chromium
- [x] `npm run build` — green, all 5 API routes compiled
- [x] All endpoints return the standardized envelope; bad input → clean 400/429 with a user-safe message


## 2026-12-03 — Phase 2 Step 6 completed
- Created dedicated Neon project ai-slop-checker (Free organization, aws-us-east-2, PostgreSQL 17).
- Created isolated production and preview branches; provisioned pooled application connection strings in Vercel without exposing them in source.
- Applied versioned schema for site_scans, site_scan_pages, and site_scan_events; added lease expiry for safe worker retries.
- Tested schema on temporary Neon branches, including insert/page-write/read/delete behavior, before applying migrations to production.
- Configured existing free Upstash QStash US East 1 region for signed production worker delivery, with a regional API URL, exponential retries, two-worker concurrency cap, six activations/minute, and signed failure callback. No plan upgrade or paid add-on.
- Added async scan creation, worker leases, page/report/event persistence, status polling, signed failure/cleanup endpoints, 30-day expiry, structured JSON lifecycle logs, and browser progress polling.
- Production and Preview database environment variables are set separately; Production has QStash credentials and canonical callback URL.
- Local verification after review fixes: 57 smoke/API checks, 10 crawler tests, 12 Playwright E2E tests (including 429 retry and resume), TypeScript, ESLint, npm audit (0 vulnerabilities), and production build all passed. Neon include_text insert/claim behavior was verified on Preview.
- Greptile review findings fixed: persist include_text for queued jobs; retry temporary status 429/5xx; retain scan IDs and expose Resume scan; correct the footer's storage disclosure.
- PR #8 was merged and deployed to Production. The daily QStash cleanup schedule is active. The live production worker was verified after deployment.


## 2026-12-03 — Phase 2 Step 7 in progress
- Rejected an in-process Vercel Chromium design during security review because it would execute untrusted website JavaScript too close to application runtime secrets.
- Added a separate Docker-based Playwright renderer service. It runs as a non-root user with Chromium sandboxing and a dedicated seccomp profile; the browser process receives a minimal environment without the service bearer token.
- The app validates DNS and sends a pinned public IP. The renderer maps only the requested hostname to that address and fails other hostname lookups closed.
- Browser requests are limited to same-host HTTP(S), standard ports, GET/HEAD, and robots-allowed paths. Third-party hosts, IP-literal destinations, WebSockets, service workers, downloads, and state-changing requests are blocked.
- The service handles one active render at a time, creates a fresh browser context per page, reuses a browser process only within the same scan session/host/IP, and closes it after the scan or idle timeout.
- App rendering is optional and fail-safe: when the service is not configured or unavailable, the original static HTML is analyzed. Reports expose rendering availability, attempts, failures, and per-page render status.
- Added separate service Docker/Compose files, an HTTPS + bearer-token deployment guide, service security tests, service TypeScript/audit checks in CI, and old-report compatibility in the UI.
- Current local checks: main TypeScript, renderer TypeScript, ESLint, 57 smoke/API checks, 20 crawler/render/security tests, both dependency audits (0 vulnerabilities), production build, and 12/12 Playwright E2E tests pass. Vercel Preview and GitHub CI are pending. The Docker image was not built in the temporary workspace because no Docker runtime is available there; CI currently validates service source, dependencies, and seccomp JSON, with deployment validation still required.
- GitHub review found four renderer issues: Chromium sandbox opt-in, render budget starting before discovery, same-scan render requests racing the single-slot service, and stalled browser calls retaining the slot. Fixed all four: enabled Chromium sandbox, start the budget at the first actual render, serialize rendering per scan, and add a server-side hard deadline with browser termination on timeout/client disconnect. Local checks rerun after fixes: TypeScript, renderer TypeScript, ESLint, 57 smoke/API checks, 20 crawler/render/security tests, 12 Playwright E2E tests, both dependency audits (0 vulnerabilities), and production build all pass. Pending: push review fixes to PR #9 and wait for fresh CI/re-review. The renderer service itself still needs deployment on the user's server and BROWSER_RENDERER_URL/BROWSER_RENDERER_TOKEN configuration; production remains unchanged.


## 2026-12-06 — Recent engineering milestones
- PR #19 redesigned scan progress and audit report experience; merged and deployed after browser tests, TypeScript, ESLint, and production build passed.
- PR #20 hardened API errors, request parsing, polling recovery, and user-safe failure handling; merged after CI passed.
- PR #21 centralized bounded API stream reading and added regression coverage for oversized streamed JSON without Content-Length; merged after the full CI pipeline passed.
- Phase 4.2 audit reconciled prototype-era documentation with the deployed Next.js 16 / React 19 / Node 22 architecture and current Neon, QStash, Redis, static HTML crawling, and Vercel AI Gateway integrations.
- Root `tsx` was moved to `devDependencies`; the isolated `browser-renderer` retains `tsx` as a runtime dependency in its separate package.
- Removed an unused duplicate npm audit alias while retaining `security:check`; corrected static HTML crawling and self-hosted renderer documentation so it does not claim unverified runtime use or equivalent socket-level IP pinning.
- Centralized hostname normalization across crawler and renderer boundaries, then centralized public host-label normalization and scan UUID validation across API/report routes. Added IPv6 and site-identity regression tests.
- PRs #22–#26 are merged. PR #27 consolidated the final source-level helpers and tests; it was merged after application, renderer integration, production-build, browser E2E, dependency and security checks passed. PR #28 then separated scan contracts and AI narrative generation. Production deployment and environment configuration were not changed.


## 2026-12-06 — Phase 4.3 active
- PR #28 separated the shared site scan report contract from the runner and extracted optional AI narrative generation; merged after full CI passed.
- Extracted fixed-window rate limiting into `lib/rate-limit.ts`; the shared API module re-exports the same function and result type to preserve existing route imports. Existing API regression coverage continues to exercise the facade and local fallback.
- Current browser-rendering refactor moves JavaScript-shell detection, render deadline helpers, and bounded DOM serialization into `lib/site/render-utils.ts`; static HTML crawling connection, context, navigation, request policy, and shutdown remain in `render.ts`.
- Production deployment and production configuration remain unchanged.


## 2026-12-07 — Phase 4.3 next extraction
- Move bounded request-body/provider-response stream parsing and `ApiRequestError` into `lib/api-payload.ts`; preserve `lib/api.ts` compatibility exports so existing API route imports remain stable.
- Preserve the 256 KiB request limit, 64 KiB default provider-response limit, lenient/strict parsing semantics, cancellation/lock cleanup, and stable error codes.
- No route behavior, rate-limit policy, URL validation, scan behavior, database, static HTML crawling, or deployment configuration changes.
