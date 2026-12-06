# Active Context

## Current state — 2026-12-06

- Production application: https://ai-slop-checker-five.vercel.app/
- Stack: Next.js 16, React 19, TypeScript, Node.js 22, Vercel.
- Website scanning: bounded same-host crawl, robots-aware discovery, Neon persistence, QStash background jobs, Redis rate limiting, worker lease fencing, report aggregation, and resumable status polling.
- Optional JavaScript rendering: Browserless CDP integration is implemented. Production has a server-only Browserless token configured; the application still requires runtime verification that a real scan invokes Browserless successfully. Static HTML remains the fallback.
- A hardened self-hosted Chromium renderer remains in `browser-renderer/` as a stricter-egress alternative. Do not describe Browserless as having equivalent socket-level IP pinning.
- UX/progress/report redesign is merged and deployed.
- Phase 3 error handling and recovery work is merged.
- Phase 4 codebase cleanup is active. Phase 4.1 shared bounded-stream parsing is merged. Phase 4.2 dependency and repository audit is underway.
- PR #22 updates stale memory-bank engineering documentation; it is a documentation-only draft pending CI.
- Current engineering policy: work on `Update`, open focused PRs against `main`, wait for all checks, and merge only after the user explicitly asks. Do not deploy production or change production configuration without authorization.

## Known limitations / follow-ups

- Browserless remote egress does not expose socket-level IP pinning. Complete adversarial SSRF and DNS-rebinding verification before broad public use.
- Website audit coverage remains an initial set of HTML/content checks, not a complete AEO, structured-data, accessibility, Core Web Vitals, security-header, pricing, conversion, or competitor audit.
- Browserless runtime usage has not been proven by a successful production scan in the current verification record.
