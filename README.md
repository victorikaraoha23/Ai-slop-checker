# AI Slop Checker

**AI Slop Checker is a website and content quality auditing tool.** It analyzes text, documents, screenshots, and multi-page websites for observable quality, structure, SEO-hygiene, and content signals. Reports should explain evidence and limitations; heuristic signals must never be presented as proof of AI authorship.

- **Live website:** https://ai-slop-checker-five.vercel.app/
- **Source:** https://github.com/victorikaraoha23/Ai-slop-checker
- **Status:** The application and bounded persistent website-scan pipeline are deployed. The replacement isolated Chromium renderer is implemented but its separate production service is not yet deployed and connected.

## Current capabilities

| Analysis mode | Implemented capability |
| --- | --- |
| Website URL | Persistent asynchronous scans in production; same-host discovery through internal links and sitemaps; robots.txt-aware crawling; bounded page/depth/time limits; HTML/content checks; builder fingerprints; aggregated findings; coverage and page status; prioritized improvement suggestions; optional AI explanation |
| JavaScript rendering | Separate authenticated, IP-pinned Chromium service is implemented. Until a production renderer endpoint is configured, scans use static HTML and report rendering as unavailable/disabled. |
| Text | Eight-engine heuristic ensemble covering phrase patterns, burstiness, vocabulary, repetition, readability, predictability, structure, and sentiment |
| Documents | Extracts text from PDF, DOCX, TXT, and Markdown before text analysis |
| Screenshot | Client-side visual-signal analysis of uploaded screenshots |

### Website scan limits

The production runner currently requests at most 20 pages, depth 3, concurrency 3, up to 3 sitemap documents, and a 15-second crawl budget. JavaScript rendering, when configured, is limited to 3 pages and a 7-second total renderer budget. These are deliberate safety and execution limits, not a claim of exhaustive site coverage. Every report must be interpreted alongside its discovered/scanned/failed/skipped counts and coverage.

## Analysis limitations

The text analyzer is an experimental weighted heuristic index. Its phrase, rhythm, vocabulary, repetition, readability, common-word, structure, and sentiment checks are descriptive style measurements—not a validated AI-authorship classifier. Scores are not probabilities. These signals can produce false positives and false negatives and must not be used to accuse a person or business of using AI.

Website findings describe observable page content and markup. A missing metadata field is an optimization opportunity, not automatically a search-ranking penalty. A builder fingerprint is an identification signal, not a quality verdict. Optional OpenRouter analysis summarizes supplied evidence; it is not the source of truth and must not invent findings.

Current website audits are an initial set of HTML and content checks. Comprehensive AEO, structured-data validation, accessibility, Core Web Vitals, security-header analysis, pricing intelligence, conversion analysis, competitor analysis, and automated remediation are not yet complete capabilities.

## Architecture and infrastructure

- **Application:** Next.js App Router, React, TypeScript, Node.js 22, hosted on Vercel.
- **Persistence:** Neon PostgreSQL for scan state, events, page findings, and report data. Scan data has a 30-day retention period; fetched HTML is not persisted.
- **Queue:** Upstash QStash for durable asynchronous production scan delivery and retries.
- **Rate limiting:** Upstash Redis REST API. Production and Preview fail closed if Redis is unavailable.
- **Rendering:** Separate Dockerized Chromium service with bearer authentication, public-IP validation/pinning, same-host request policy, robots checks, per-page contexts, and resource limits. The app retains static HTML when rendering is unavailable.
- **AI:** Optional OpenRouter second opinion, bounded by request timeout and response size.

The application and browser renderer are separate trust boundaries. The renderer receives no database, queue, or AI credentials. Host-level egress controls remain required defense-in-depth; browser request filtering and Chromium resolver rules alone are not a guarantee of socket-level isolation.

## Local development

Requirements: Node.js 22 and npm.

```bash
git clone https://github.com/victorikaraoha23/Ai-slop-checker.git
cd Ai-slop-checker
npm ci
npm run dev
```

Optional environment variables include `OPENROUTER_API_KEY` and `OPENROUTER_MODEL`. Persistent website scans additionally require the database, queue, and rate-limit configuration described in [docs/architecture.md](docs/architecture.md). Never commit secrets.

## Verification

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

GitHub Actions runs these checks for pushes to `main` and `Update`, and pull requests targeting `main`. Inspect the actual workflow run before merging.

## Engineering documentation

See [docs/architecture.md](docs/architecture.md) for the current architecture, invariants, operational requirements, known gaps, and the approved evolution path. See [browser-renderer/README.md](browser-renderer/README.md) for renderer deployment instructions.

## Attribution

The repository's method notes reference research published with [SlopTotal](https://github.com/pablocaeg/sloptotal), including short-text adjustment and builder-fingerprint research. This application is an independent implementation and does not claim ownership of that upstream research.
