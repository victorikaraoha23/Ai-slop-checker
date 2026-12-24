# Project Brief — AI Slop Checker

## Product

AI Slop Checker is a website and content quality auditing tool. It analyzes text, documents, screenshots, and multi-page websites for observable quality, structure, SEO hygiene, and content signals. It provides evidence-backed findings, coverage information, scores, and prioritized recommendations.

It is not an AI-authorship detector. Heuristic signals can produce false positives and false negatives; scores are not probabilities and must not be used as proof that a person or business used AI.

## Current capabilities

- Website URL: persistent asynchronous scans, same-host discovery through internal links and sitemaps, robots-aware crawling, bounded HTML/content checks, builder fingerprints, aggregated findings, coverage/page status, prioritized suggestions, and optional AI explanation.
- JavaScript rendering: optional static HTML crawling-managed Chromium through Playwright CDP. Static HTML remains the fallback. static HTML crawling is a separate trust boundary and does not provide socket-level IP pinning.
- Text: eight-engine heuristic ensemble covering phrase patterns, burstiness, vocabulary, repetition, readability, predictability, structure, and sentiment.
- Documents: PDF, DOCX, TXT, and Markdown text extraction before text analysis.
- Screenshot: client-side visual-signal analysis; uploaded pixels are analyzed in the browser.

## Architecture

- Next.js 16 App Router, React 19, TypeScript, Node.js 22, hosted on Vercel.
- Neon PostgreSQL stores scan state, lifecycle events, page findings, and report data.
- Upstash QStash delivers asynchronous website-scan jobs and retries.
- Upstash Redis REST API provides distributed rate limiting.
- Optional Vercel AI Gateway analysis explains supplied evidence; it is not the source of truth.
- The repository retains a hardened self-hosted Chromium renderer as a stricter-egress alternative.

## Product boundaries and limitations

Website scans are bounded, not exhaustive. Reports must show discovered/scanned/failed/skipped counts and coverage. Initial website checks do not yet constitute comprehensive AEO, structured-data, accessibility, Core Web Vitals, security-header, pricing-intelligence, conversion, or competitor audits. See `README.md` and `docs/architecture.md` for the authoritative current state, limits, and security invariants.

## Live application

https://ai-slop-checker-five.vercel.app/
