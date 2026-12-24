# Tech Context

## Application runtime

- Framework: Next.js 16 App Router, React 19, TypeScript 5.
- Runtime: Node.js 22 only (`>=22.0.0 <23.0.0`), matching Vercel and CI.
- Hosting: Vercel. API routes use bounded execution; website scans run asynchronously in Production.
- Styling: hand-written CSS in `app/` and component styles; no utility CSS framework.
- Package manager: npm with committed lockfiles. Use `npm ci` for reproducible installs.

## Application dependencies

- `@neondatabase/serverless`: Neon PostgreSQL access.
- `@upstash/qstash`: durable website-scan job delivery and retries.
- `@vercel/analytics` and `@vercel/speed-insights`: hosted application telemetry.
- `mammoth` and `pdfjs-dist`: DOCX and PDF text extraction.
- `parse5`: HTML parsing.
- `playwright-core`: optional static HTML crawling CDP browser rendering.
- `tsx`: TypeScript execution for repository test scripts; the isolated renderer has its own runtime dependency declaration.

## Supporting infrastructure

- Neon PostgreSQL stores scan lifecycle state, events, page findings, and reports.
- Upstash QStash delivers asynchronous scan jobs and retries.
- Upstash Redis REST API provides distributed rate limiting.
- static HTML crawling is an optional managed Chromium provider. It is not equivalent to the repository's pinned-IP self-hosted renderer; see `docs/architecture.md` for the security boundary.
- Vercel AI Gateway is an optional evidence-grounded explanation provider.

## Repository layout

- `app/`: Next.js pages, layouts, and API route handlers.
- `components/`: UI components.
- `lib/`: API helpers, safe fetching, analysis, and website-scan domain modules.
- `browser-renderer/`: separately packaged hardened Chromium renderer.
- `db/migrations/`: versioned PostgreSQL migrations.
- `tests/` and `e2e/`: unit/API and browser tests.

## Development and verification

Requirements: Node.js 22 and npm.

```bash
npm ci
npm run dev
```

Before proposing a change for merge, run the relevant checks:

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
npm run typecheck:renderer
npm run audit:renderer
```

GitHub Actions runs the full application, renderer integration, dependency-audit, production-build, and browser-test pipeline. Keep application and renderer lockfiles separate because they are installed and deployed independently.

## Configuration

See `.env.example` and `docs/architecture.md` for the current environment variables, required production services, operational limits, and security invariants. Never commit credentials or expose server-only values through `NEXT_PUBLIC_` variables.
