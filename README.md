# AI Slop Checker

AI Slop Checker audits websites and submitted content for observable quality issues. It combines deterministic checks with Vercel AI Gateway interpretation and returns evidence, coverage, and practical fixes. It is not an AI-authorship detector.

- Live website: https://ai-slop-checker-five.vercel.app/
- Source: https://github.com/victorikaraoha23/Ai-slop-checker

## MVP capabilities

| Mode | What it does |
| --- | --- |
| Website URL | Crawls same-host HTML pages from internal links and sitemaps, obeys robots.txt, prioritizes pricing/product/about/contact pages, removes common tracking parameters, and reports discovered/scanned/failed/skipped coverage. Checks titles, descriptions, canonical URLs, viewport metadata, H1s, structured-data presence, image alt attributes, placeholders, generic copy signals, builder markers, and site-wide content evidence. Vercel AI Gateway interprets the collected evidence and bounded excerpts from every successfully scanned page, then suggests practical improvements. |
| Text | Runs the existing eight-engine writing-style heuristic analysis and adds an evidence-grounded AI review when Gateway is configured. |
| Documents | Extracts text from PDF, DOCX, TXT, and Markdown, runs the same heuristic analysis, and adds an AI writing review. Scanned/image-only PDFs use Gateway PDF vision fallback when available; they do not receive deterministic text-engine scores. |
| Screenshot | Runs local pixel checks and sends a resized screenshot to a vision-capable Vercel AI Gateway model for visual UX feedback. The screenshot is sent to Vercel AI Gateway and is not added to website scan history. |

## Website crawl boundaries

- Up to 20 pages, depth 3, concurrency 3, three sitemap documents, and a 15-second crawl budget.
- Same-host HTTP(S) only, public-address DNS validation, redirect validation, robots.txt checks, bounded response bodies, and bounded request timeouts.
- Static HTML only. JavaScript is not executed. Client-rendered text and links may be absent from the report; crawl coverage and this limitation are shown in the report.
- Important commercial and trust pages are prioritized within the crawl budget. This is a bounded audit, not a guarantee that every page on a site was discovered.

## AI provider

All AI interpretation uses Vercel AI Gateway. The default models are alibaba/qwen3.7-flash with openai/gpt-5-nano as a transient-failure fallback. Both support text, image, and file input. The integration uses the Gateway's OpenAI-compatible endpoint, restricts routing to providers that disallow prompt training, and does not require provider-specific API keys.

- On Vercel, the app uses the official @vercel/oidc helper to read the rotating request-context OIDC token. Local Vercel development can use VERCEL_OIDC_TOKEN.
- For local development, set AI_GATEWAY_API_KEY.
- Optional overrides: AI_GATEWAY_MODEL and AI_GATEWAY_FALLBACK_MODEL.
- AI failures never erase deterministic results; the UI reports when AI interpretation is unavailable.

## Scoring and limitations

Scores are based on concrete, observable issues. SEO, AEO, accessibility and metadata checks are informational unless a defect is directly measurable; missing structured data or a short description does not automatically increase the issue score. Generic phrases and writing-style patterns are weak editorial signals, not proof of AI authorship.

The MVP does not include JavaScript rendering, Core Web Vitals, automated broken-link checks, full WCAG auditing, security-header analysis, competitor benchmarking, billing, or automated code remediation. Pricing and trust analysis is based on the pages and content actually discovered, not an assumption that every business must publish public prices.

## Stack

Next.js App Router, React, TypeScript, Node.js 22, Vercel, Neon PostgreSQL, Upstash QStash, Upstash Redis, and Vercel AI Gateway. Website scan state and findings are stored for up to 30 days; fetched HTML and uploaded documents/screenshots are not saved to scan history.

## Local development

Requirements: Node.js 22 and npm.

~~~bash
npm ci
npm run dev
~~~

Set the environment variables in .env.example. Persistent website scans require Neon, QStash, and Upstash Redis. AI review requires Vercel OIDC or AI_GATEWAY_API_KEY.

## Verification

~~~bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
~~~
