# Engineering architecture and standards

## 1. Product boundary

The current application is a single-project website, text, document, and screenshot analysis tool. It is not yet the planned whole-site crawling and website-intelligence platform.

Keep current capabilities and planned capabilities clearly distinguished in code, documentation, UI, and sales claims. A feature is not complete until it is implemented, tested, and its coverage limitations are reported.

## 2. Current runtime

- Next.js App Router with React and TypeScript.
- Node.js 22 or newer for local development, CI, and deployment.
- npm with the committed package-lock.json.
- Vercel deployment.
- Playwright for browser-level tests.

Use `npm ci` in automation and CI. Do not use `npm install` in CI because it may rewrite the dependency lockfile.

## 3. Application boundaries

- `app/`: routes, layouts, pages, and HTTP route handlers.
- `components/`: reusable UI components.
- `lib/`: domain logic and shared server/client utilities.
- `lib/text/`: text-analysis engines and ensemble.
- `lib/site/`: current website fingerprinting logic.
- `tests/`: unit and API smoke tests.
- `e2e/`: Playwright browser tests.

Keep domain analysis independent from HTTP request/response handling. Route handlers should validate inputs, invoke domain functions, and translate results into the shared API response envelope.

## 4. API conventions

- Use the shared `jsonOk` and `jsonErr` helpers for JSON API responses.
- Validate and bound all user-controlled input before expensive processing.
- Return user-safe error messages; never expose stack traces, secrets, or provider payloads.
- Apply explicit timeouts to outbound network and AI-provider requests.
- Use the Upstash Redis distributed rate limiter; Production and Preview fail closed if Redis is unavailable.
- The durable scan UUID doubles as the request ID; scan lifecycle events are persisted in Neon and emitted as structured JSON logs.

## 5. Security controls currently implemented

- Both website URL analysis routes use the shared `lib/safe-fetch.ts` fetcher.
- Hostnames are resolved before connecting; private, reserved, link-local, loopback and unsupported transition ranges are rejected.
- The selected validated IP is pinned to the outbound socket, and every redirect is independently revalidated.
- Only HTTP/HTTPS on their standard ports is accepted. Redirect count, response bytes, DNS lookup time and request duration are bounded.
- JSON request bodies are streamed with a 256 KB cap.
- Document uploads are streamed with an 8 MB file plus bounded multipart-overhead cap before multipart parsing; the extracted file size is checked again.
- OpenRouter configuration is read through a server-only helper; AI calls have explicit timeouts.
- Production CSP no longer permits `unsafe-eval`, and the unused wildcard Next Image remote-host rule has been removed.
- CI reports npm dependency advisories on every run.

## 6. Known security work still required

- The application uses Upstash Redis for distributed fixed-window rate limiting. Preview and Production fail closed with HTTP 503 when Redis is unavailable.
- Commercial launch still requires authenticated customer quotas, request IDs, structured logging, abuse monitoring, and a full deployment/WAF review.
- OpenRouter responses are streamed with a 64 KB response-body ceiling and a per-request timeout.
- Add authenticated quotas, request IDs, structured logging, abuse monitoring, and a full deployment/WAF review before commercial launch.
- Security headers are defense-in-depth, not a substitute for route-level controls.

## 7. Verification

Before a change is merged to `main`, require:

1. `npm ci`
2. `npm run typecheck`
3. `npm test`
4. `npm run build`
5. `npm run test:e2e`

The GitHub Actions workflow is intended to automate these checks. Do not treat a workflow configuration or a Vercel deployment status as proof that all tests passed; inspect the actual run and job results.

CI also runs ESLint and a high/critical dependency audit. Inspect the latest run rather than relying on a previous successful run.

## 8. Change management

- `main` is the production branch.
- `Update` is the single active engineering branch.
- Do not create additional long-lived branches.
- Do not merge or deploy a production change without explicit owner approval.
- Prefer small, reviewable commits with tests and documentation updated alongside behavior changes.

## 9. Planned platform architecture (not implemented)

The target platform is a modular monolith with asynchronous scan execution:

1. Next.js application and authenticated customer workspace.
2. PostgreSQL persistence for projects, scans, pages, findings, reports, and usage.
3. Background job orchestration for discovery, crawling, analysis, scoring, and report generation.
4. Isolated browser rendering for JavaScript-heavy sites.
5. Deterministic analysis engines plus specialist AI analysis.
6. Evidence validation, deduplication, explainable scoring, and customer-approved remediation.
7. Shared rate limiting, object storage, monitoring, and transactional notifications.

Adopt infrastructure only when a concrete implemented feature requires it. Do not add database, queue, browser, billing, or storage dependencies merely to make the architecture diagram look complete.

## 10. Framework security migration (2026-11-30)

- Upgraded Next.js from the unsupported 14.x line to the stable 16.4.6 release.
- Upgraded React and React DOM to 19.3.1 and aligned the React type packages.
- Migrated Node-only package configuration to Next.js 16 `serverExternalPackages`.
- Regenerated `package-lock.json` from the package manifest in CI; installs remain reproducible with `npm ci`.
- The dependency upgrade workflow passed `npm audit --audit-level=high`, TypeScript validation, unit/API tests, the production build, and Playwright browser tests.
- This audit result means no high- or critical-severity advisories were reported for the regenerated dependency tree at the time of the run; it is not a guarantee against undisclosed vulnerabilities.
- Next.js 16 is verified on the engineering branch only. Production remains on `main` until an explicit owner-approved merge and deployment.

## 11. Production rate-limit configuration

The API rate limiter uses the Upstash Redis REST API. Configure these server-only Vercel environment variables for **Production and Preview** before deploying this branch:

- `UPSTASH_REDIS_REST_URL`: HTTPS REST endpoint for the Upstash Redis database.
- `UPSTASH_REDIS_REST_TOKEN`: read/write REST token for that database.

Do not prefix either variable with `NEXT_PUBLIC_`, commit their values, or expose them in browser code. Local development without these values uses an in-memory fallback. Production and Preview fail closed with HTTP 503 when Redis is missing or unreachable; they do not silently fall back to per-instance counters. Re-deploy after adding or changing the variables.

The current per-minute limits remain route-specific: text 40, document upload 15, roast 8, site scan 20, and page check 20 requests per client key. These are initial abuse-control limits, not customer-plan quotas. Outbound AI-provider responses are capped at 64 KB before JSON parsing.

## 12. Static analysis

- ESLint 10 is configured through the Next.js 16 flat configuration.
- `npm run lint` invokes the ESLint CLI with zero warnings allowed.
- CI runs the lint check alongside the dependency audit, typecheck, unit/API tests, production build, and browser tests.


## 13. HTML document parsing

- HTML structure checks use the WHATWG-compatible parse5 HTML5 parser rather than regular-expression tag matching.
- SEO metadata is inspected in the parsed document head; heading checks inspect visible H1 elements in the parsed body.
- Script/style/template contents, HTML comments, hidden elements (including hidden ancestor containers), and malformed-but-recoverable markup are handled as document structure rather than raw text patterns.
- Website copy extraction uses parsed visible text and excludes navigation/footer/aside regions from the text-style analysis sample.
- These checks inspect the fetched HTML response. They do not replace browser rendering; JavaScript-only content still requires the planned isolated rendered-page inspection.


## 14. Bounded whole-site discovery crawler (Phase 2, Step 4)

- Domain service: `lib/site/crawl.ts`; the HTTP route remains separate.
- Discovery uses the submitted URL, same-host internal links, robots.txt sitemap declarations, and /sitemap.xml.
- Every page, robots file, and sitemap request uses the shared DNS-pinned SSRF-safe fetcher; redirects are independently revalidated.
- Crawl scope is strict same-host HTTP(S). Credentials and non-standard ports are rejected; fragments and trailing slashes are normalized.
- Robots.txt Allow/Disallow rules are honored for the `slopcheck` user agent. If robots.txt cannot be checked (other than a confirmed 404/410), crawling stops conservatively.
- Defaults: 30 pages, depth 3, concurrency 3. Hard ceilings: 50 pages, depth 5, concurrency 4. Fetches retain the existing 600 KB and 15-second bounds.
- Results include discovered/scanned/failed/skipped counts, coverage, sitemap sources, robots availability, applied limits, and queue completion.
- The crawler service is integrated into /api/site by Phase 2, Step 5 (see section 15). The initial integration used a deliberately small synchronous crawl budget; durable background jobs and persistence are implemented in Phase 2, Step 6 (see section 16).


## 15. Bounded whole-site scan integration (Phase 2, Step 5)

- /api/site now invokes the same-host crawler and analyzes each successfully fetched page with the existing deterministic HTML/content analyzers.
- The synchronous route is deliberately capped at 6 pages, depth 2, concurrency 3, two sitemap documents, an 18-second total crawl budget, and a 4-second per-request budget. The route's AI summary is separately capped at 6 seconds.
- DNS resolution and the HTTP request share one per-fetch deadline. Redirects remain independently validated and pinned to a vetted public address.
- Page findings are deduplicated by detector ID. A repeated issue increases the reported affected-page count and sample URLs, not the score; the same defect is not counted once per page.
- The report includes discovered/scanned/failed/skipped counts, coverage, robots status, queue completion, and per-page status. It never returns fetched HTML to the browser.
- If no page can be safely scanned, the endpoint returns a clear error instead of presenting an empty scan as a clean result.
- The first version used a small synchronous sample to fit the existing Vercel route budget. Phase 2, Step 6 replaces the production path with durable QStash jobs and persistent Neon scan records; see section 16.


## 16. Persistent scan jobs and report storage (Phase 2, Step 6)

- Scan persistence uses a dedicated Neon PostgreSQL project named ai-slop-checker in the existing Vikara organization. Production and Preview use separate Neon branches and pooled connection strings; the application never connects with a privileged owner role.
- SQL migrations are versioned under db/migrations/ and were tested on temporary Neon branches before being applied to the production database branch.
- site_scans stores the target, state, stage, counts, coverage, retry count, worker lease, report JSON, timestamps, and 30-day expiry. site_scan_pages stores page-level status and structured findings without retaining fetched HTML. site_scan_events records durable stage/progress events.
- Production /api/site creates a scan row (including the user's include_text preference) and publishes a QStash message. The signed /api/site/worker endpoint claims the scan with a 35-second lease, performs the bounded crawl and analysis, then stores the report and page evidence. QStash retries transient failures; the worker is idempotent for completed scans and concurrent deliveries. QStash flow control caps the worker pool at two active scans and six activations per minute. A signed failure callback marks jobs failed if all delivery retries are exhausted.
- The worker is deliberately bounded to 20 pages, depth 3, concurrency 3, a 15-second crawl budget, 3-second request timeout, three sitemap documents, and a 3.5-second AI summary timeout so it fits the current 30-second Vercel function budget. JavaScript rendering is limited to three application-shell pages per scan; larger and deeper crawls require a later chunked workflow.
- GET /api/site/[scanId] exposes status, progress, events, and the completed report to the holder of the high-entropy scan UUID. It applies a separate 180-requests-per-minute rate limit. The browser backs off on 429/5xx responses and retains the scan ID in session storage so a user can resume tracking after a long wait or page reload. Treat scan IDs as bearer access tokens; do not publish them.
- Local development and protected Vercel Preview can use a bounded inline fallback when QStash is not configured. Production fails closed if the database, queue token, or canonical app URL is missing.
- site_scans.expires_at is 30 days. The signed /api/site/cleanup endpoint deletes expired scans; its daily QStash cleanup schedule is enabled and active in Production.
- Environment variables are server-only: DATABASE_URL, QSTASH_TOKEN, QSTASH_URL, QSTASH_CURRENT_SIGNING_KEY, QSTASH_NEXT_SIGNING_KEY, and APP_BASE_URL. Never prefix them with NEXT_PUBLIC_ or commit values.
- The scan pipeline persists reports and page-level findings only. Raw fetched HTML is held in worker memory for analysis and is not stored in Neon or returned to the browser.


## 17. Isolated JavaScript rendering (Phase 2, Step 7)

- The Vercel worker does not launch Chromium in-process. It calls a separate authenticated browser-renderer service so untrusted website JavaScript is not executed alongside the application's Neon, QStash, OpenRouter, or Upstash credentials.
- The service is a separately deployed Playwright container, runs as a non-root user with Chromium's sandbox enabled, receives no application secrets, and handles one active render at a time. Each request gets a fresh browser context; the browser process is reused only for the same scan session, host, and pinned IP.
- The app resolves the target hostname with the shared DNS validator and sends the validated public IP to the renderer. The renderer pins that hostname to the supplied IP and configures other hostname lookups to fail (loopback names are also blocked by browser request routing).
- Browser routing permits only same-host HTTP(S) GET/HEAD requests on standard ports and robots-allowed paths. Third-party hosts, IP-literal destinations, non-standard ports, state-changing methods, WebSockets, service workers, and downloads are blocked.
- Rendering is attempted only for pages that look like JavaScript application shells. At most three pages are rendered per scan, with a seven-second overall browser budget, a 3.2-second per-page navigation ceiling, and a 600 KB rendered-HTML ceiling. The crawler remains bounded to 20 pages, depth 3, concurrency 3, and a 15-second overall crawl budget.
- Rendered HTML replaces the original response for visible-text analysis and internal-link discovery. If the service is not configured, busy, unavailable, or over budget, the original static HTML is retained and the report records rendering availability and failures.
- The service returns rendered HTML only to the app for in-memory analysis. It does not persist HTML or reports. The main app stores only page metadata, findings, and aggregate rendering counts.
- The service is deployed separately (Docker) and exposed to Vercel only through HTTPS with a bearer token. Server-only environment variables are BROWSER_RENDERER_URL and BROWSER_RENDERER_TOKEN. If either is absent, rendering is disabled and static HTML remains the supported fallback.
- This is a constrained first pass, not a full remote browser farm. It does not execute third-party integrations, POST-based app APIs, authenticated pages, or arbitrary cross-origin requests. Coverage is explicitly reported rather than implying those resources were inspected.
