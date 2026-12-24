# System Patterns

## Architecture

- app/: Next.js App Router pages, layouts, and API route handlers.
- components/: UI for website scans, text, documents, screenshots, and reports.
- lib/api.ts: shared API parsing, validation, response, rate-limit, and bounded-body helpers.
- lib/safe-fetch.ts: SSRF-aware outbound fetching, DNS validation, redirect validation, and socket-level IP pinning.
- lib/site/: bounded static crawling, robots policy, persistence, queue integration, scan orchestration, reporting, and builder fingerprints.
- lib/ai-gateway.ts: Vercel AI Gateway client with OIDC/API-key auth, bounded requests, fallback models, and non-fatal provider failures.
- lib/text/: text-analysis engines and ensemble.
- browser-renderer/ and lib/site/render.ts: legacy renderer code retained for reference; not used by the MVP.
- db/migrations/: versioned Neon PostgreSQL schema migrations.
- tests/ and e2e/: unit/API and browser end-to-end tests.

## Production flow

1. The client submits a website URL to POST /api/site.
2. The API validates and normalizes the URL, applies Redis rate limiting, and creates a Neon scan record.
3. Production publishes a QStash job and returns a scan ID.
4. The signed worker claims the scan using a database lease.
5. The crawler checks robots.txt, discovers bounded same-host pages from links and sitemaps, prioritizes commercial/trust pages, and fetches static HTML through the SSRF-safe fetcher.
6. Deterministic analyzers create evidence-backed findings; Vercel AI Gateway interprets only supplied evidence and scanned page copy.
7. The report, page findings, and lifecycle events are persisted; the client polls scan status.
8. Signed failure and cleanup routes handle exhausted jobs and retention.

## Key decisions and invariants

- Keep the product a modular monolith; domain logic belongs in lib/, not route handlers.
- Heuristic scores describe observable signals; they are not AI-authorship probabilities.
- Website scans are bounded and must report coverage; JavaScript execution is disabled for MVP.
- Static outbound fetches retain DNS validation and socket-level IP pinning.
- Vercel AI Gateway is the sole AI provider. Use Vercel OIDC in deployments and an AI Gateway API key for local development.
- Gateway routing must disallow prompt training; if no compliant provider is available, preserve deterministic results and report AI unavailability.
- Keep uploaded documents and screenshots transient; never persist their raw content in scan history.
- Use worker leases and conditional lifecycle writes to prevent stale or duplicate workers from overwriting current scan state.
- Bound request bodies, provider responses, crawl depth, page count, concurrency, execution time, and returned HTML.
- Never expose stack traces, provider payloads, internal IPs, or secrets to clients.
- Recommendations must map to concrete findings; AI explanations may only explain supplied evidence.

See docs/architecture.md for the detailed architecture and security standards.
