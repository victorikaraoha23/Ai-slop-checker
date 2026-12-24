# Active Context

## Current state — 2026-12-24

- Product: AI Slop Checker is a website and content quality auditor, not an AI-authorship detector.
- Stack: Next.js 16, React 19, TypeScript, Node.js 22, Vercel, Neon, QStash, Upstash Redis, and Vercel AI Gateway.
- Website scans: bounded same-host static HTML crawl, robots.txt, internal links, sitemap discovery, important-page prioritization, coverage reporting, Neon persistence, QStash workers, Redis rate limits, and lease-protected scan lifecycle.
- JavaScript rendering: disabled for MVP. No Browserless or self-hosted renderer deployment is required. Reports disclose static HTML coverage limits.
- AI: Vercel AI Gateway with alibaba/qwen3.7-flash primary and openai/gpt-5-nano fallback. Uses the official @vercel/oidc helper on Vercel, AI_GATEWAY_API_KEY locally, and no-prompt-training provider routing.
- Inputs: website URL, pasted text, PDF/DOCX/TXT/Markdown, screenshots. Scanned PDFs use Gateway PDF vision when text extraction is unavailable; screenshots use Gateway vision review.
- AI Gateway reliability work is in PR #41. MVP completion work is being developed on top of that branch and must be merged only after the user approves.
- Current change process: focused PRs against main, all checks passing, manual merge only. Do not deploy production, alter production environment variables, or run production scans without explicit authorization.

## MVP boundaries

- Website crawling is static HTML only, up to 20 pages, depth 3, 15-second crawl budget.
- Document uploads and screenshots are transient; website scan reports persist for the existing retention period.
- Scoring is evidence-based and conservative. Writing-style indicators are not authorship probabilities.
- No Unstructured service, new backend, database, renderer host, or additional infrastructure is required for MVP.
