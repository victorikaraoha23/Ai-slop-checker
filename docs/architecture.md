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
- Do not treat the current in-memory rate limiter as a distributed or production-grade control. Replace it with shared storage before public scale.
- Add request IDs and structured server-side logging before introducing asynchronous scan jobs.

## 5. Security requirements

- Treat every user-supplied URL as hostile.
- Hostname string checks alone are not sufficient SSRF protection. Future URL fetching must validate DNS answers and actual connection destinations, revalidate every redirect, defend against DNS rebinding, restrict protocols and ports, and enforce response/time limits.
- Keep AI provider credentials server-side only.
- Bound upload sizes before reading complete request bodies into memory.
- Avoid logging secrets, full uploaded documents, or unnecessary personal data.
- Security headers are defense-in-depth, not a substitute for route-level controls.

## 6. Verification

Before a change is merged to `main`, require:

1. `npm ci`
2. `npm run typecheck`
3. `npm test`
4. `npm run build`
5. `npm run test:e2e`

The GitHub Actions workflow is intended to automate these checks. Do not treat a workflow configuration or a Vercel deployment status as proof that all tests passed; inspect the actual run and job results.

Linting is not yet configured reliably in the current dependency manifest. Add ESLint and a compatible Next.js/TypeScript configuration together with a regenerated lockfile before making lint a required check.

## 7. Change management

- `main` is the production branch.
- `Update` is the single active engineering branch.
- Do not create additional long-lived branches.
- Do not merge or deploy a production change without explicit owner approval.
- Prefer small, reviewable commits with tests and documentation updated alongside behavior changes.

## 8. Planned platform architecture (not implemented)

The target platform is a modular monolith with asynchronous scan execution:

1. Next.js application and authenticated customer workspace.
2. PostgreSQL persistence for projects, scans, pages, findings, reports, and usage.
3. Background job orchestration for discovery, crawling, analysis, scoring, and report generation.
4. Isolated browser rendering for JavaScript-heavy sites.
5. Deterministic analysis engines plus specialist AI analysis.
6. Evidence validation, deduplication, explainable scoring, and customer-approved remediation.
7. Shared rate limiting, object storage, monitoring, and transactional notifications.

Adopt infrastructure only when a concrete implemented feature requires it. Do not add database, queue, browser, billing, or storage dependencies merely to make the architecture diagram look complete.
