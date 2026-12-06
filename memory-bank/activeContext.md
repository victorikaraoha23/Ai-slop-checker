# Active Context

## Current state — 2026-12-06

- Production application: https://ai-slop-checker-five.vercel.app/
- Stack: Next.js 16, React 19, TypeScript, Node.js 22, Vercel.
- Website scanning: bounded same-host crawl, robots-aware discovery, Neon persistence, QStash background jobs, Redis rate limiting, worker lease fencing, report aggregation, and resumable status polling.
- Optional JavaScript rendering: Browserless CDP integration is implemented. Production has a server-only Browserless token configured; the application still requires runtime verification that a real scan invokes Browserless successfully. Static HTML remains the fallback.
- A hardened self-hosted Chromium renderer remains in `browser-renderer/` as a stricter-egress alternative. Do not describe Browserless as having equivalent socket-level IP pinning.
- UX/progress/report redesign is merged and deployed.
- Phase 3 error handling and recovery work is merged.
- Phase 4.1 shared bounded-stream parsing is merged.
- Phase 4.2 dependency, repository, and source-level maintainability audit is complete in code; final consolidation PR #27 is open with full CI passing and awaits the user's merge decision.
- Recent cleanup PRs: #22 reconciled project documentation; #23 moved the root test runner to development dependencies; #24 removed an unused script alias and corrected renderer docs; #25–#26 centralized hostname comparison; #27 centralizes site identity validation and host labels.
- Current engineering policy: work on `Update`, open focused PRs against `main`, wait for all checks, and merge only after the user explicitly asks. Do not deploy production or change production configuration without authorization.

## Known limitations / follow-ups

- Browserless remote egress does not expose socket-level IP pinning. Complete adversarial SSRF and DNS-rebinding verification before broad public use.
- Website audit coverage remains an initial set of HTML/content checks, not a complete AEO, structured-data, accessibility, Core Web Vitals, security-header, pricing, conversion, or competitor audit.
- Browserless runtime usage has not been proven by a successful production scan in the current verification record.
