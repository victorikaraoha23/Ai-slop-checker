# System Patterns

## Architecture

- `app/`: Next.js App Router pages, layouts, and API route handlers.
- `components/`: UI components for the forensic lab, website scans, text, documents, screenshots, and reports.
- `lib/api.ts`: shared API parsing, validation, response, rate-limit, and bounded-body helpers.
- `lib/safe-fetch.ts`: SSRF-aware outbound fetching, DNS validation, redirect validation, and socket-level IP pinning for static fetches.
- `lib/site/`: bounded crawling, robots policy, optional rendering, persistence, queue integration, scan orchestration, reporting, and builder fingerprints.
- `lib/text/`: text-analysis engines and ensemble.
- `browser-renderer/`: separately packaged hardened Chromium service, Docker configuration, and seccomp profile.
- `db/migrations/`: versioned Neon PostgreSQL schema migrations.
- `tests/` and `e2e/`: unit/API, renderer integration, and browser end-to-end tests.

## Production flow

1. The client submits a website URL to `POST /api/site`.
2. The API validates and normalizes the URL, applies Redis rate limiting, and creates a Neon scan record.
3. Production publishes a QStash job and returns a scan ID.
4. The signed worker claims the scan using a database lease.
5. The crawler observes robots.txt, discovers bounded same-host pages, and fetches static HTML through the SSRF-safe fetcher.
6. When configured, selected JavaScript-dependent pages may be rendered through Browserless CDP. Static HTML remains the fallback.
7. Deterministic analyzers create evidence-backed findings; aggregation counts distinct affected pages rather than duplicate findings.
8. The report, page findings, and lifecycle events are persisted; the client polls scan status.
9. Signed failure and cleanup routes handle exhausted jobs and retention.

## Key decisions and invariants

- Keep the product a modular monolith; domain logic belongs in `lib/`, not route handlers.
- Heuristic scores describe observable signals; they are not AI-authorship probabilities.
- Website scans are bounded and must report coverage.
- Static outbound fetches retain DNS validation and socket-level IP pinning.
- Browserless is a distinct remote-browser trust boundary. Request filtering and DNS checks reduce risk but do not equal remote socket-level IP pinning.
- Keep browser credentials server-only; block third-party browser requests, WebSockets, service workers, and state-changing methods.
- Use worker leases and conditional lifecycle writes to prevent stale or duplicate workers from overwriting current scan state.
- Bound request bodies, provider responses, crawl depth, page count, concurrency, execution time, and returned HTML.
- Never expose stack traces, provider payloads, internal IPs, or secrets to clients.
- Recommendations must map to concrete findings; AI explanations may only explain supplied evidence.

See `docs/architecture.md` for the detailed architecture and security standards.
