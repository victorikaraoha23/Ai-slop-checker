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
- Phase 4.2 maintainability audit is merged and complete.
- Phase 4.3 is active; PR #28 separated scan contracts and AI narrative generation, PR #29 extracted rate limiting, and the current focused extraction separates browser-rendering utilities from Browserless lifecycle orchestration.
- Phase 4.2 dependency, repository, and source-level maintainability audit is merged and complete (PRs #22–#27). Phase 4.3 module-boundary refactoring is in progress; PR #28 separated shared scan contracts and optional AI narrative generation.
- Recent cleanup PRs #22–#27 are merged. PR #28 is also merged; it extracted shared scan contracts and optional AI narrative generation. Current work separates pure rendering utilities (shell detection, deadline enforcement, and bounded HTML serialization) from Browserless session lifecycle orchestration.
- Current engineering policy: work on `Update`, open focused PRs against `main`, wait for all checks, and merge only after the user explicitly asks. Do not deploy production or change production configuration without authorization.

## Known limitations / follow-ups

- Browserless remote egress does not expose socket-level IP pinning. Complete adversarial SSRF and DNS-rebinding verification before broad public use.
- Website audit coverage remains an initial set of HTML/content checks, not a complete AEO, structured-data, accessibility, Core Web Vitals, security-header, pricing, conversion, or competitor audit.
- Browserless runtime usage has not been proven by a successful production scan in the current verification record.


## 2026-12-06 — Phase 4.3 active
- PR #28 separated the shared site scan report contract from the runner and extracted optional AI narrative generation; merged after full CI passed.
- Current refactor extracts Upstash/local fixed-window rate limiting into `lib/rate-limit.ts`; `lib/api.ts` retains compatibility re-exports so existing route imports and behaviour remain unchanged.
- No production deployment, environment, database, crawler, or Browserless policy changes are part of this work.
