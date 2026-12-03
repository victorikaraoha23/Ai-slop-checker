# AI Slop Checker

**A web-based content and website analysis tool.** AI Slop Checker examines text, documents, screenshots, and individual website pages for observable signals associated with low-quality or machine-generated content. It presents evidence and practical improvement suggestions rather than treating a heuristic score as proof of authorship.

- **Live website:** https://ai-slop-checker-five.vercel.app/
- **Source:** https://github.com/victorikaraoha23/Ai-slop-checker
- **Status:** Live application; broader website-intelligence platform is under development.

## Current capabilities

| Analysis mode | Current capability |
| --- | --- |
| Website URL | Fetches and analyzes one submitted page, detects supported builder fingerprints, evaluates HTML/design and copy signals, and can return an optional AI-generated second opinion |
| Text | Runs an eight-engine heuristic ensemble covering stock phrases, burstiness, vocabulary, repetition, readability, predictability, structure, and sentiment |
| Documents | Extracts text from PDF, DOCX, TXT, and Markdown files before running text analysis |
| Screenshot | Performs visual-signal analysis in the browser |

The current website analysis is not a whole-site crawler. Sitemap discovery, multi-page crawling, JavaScript-rendered page inventory, persistent scan history, comprehensive accessibility/performance/security audits, and automated remediation are planned capabilities and must not be represented as available until implemented and tested.

## Analysis limitations

The text analyzer is an experimental, weighted heuristic index. Its phrase, rhythm, vocabulary, repetition, readability, common-word, structure, and sentiment checks are descriptive style measurements—not a validated AI-authorship classifier. Scores are not probabilities, and confidence is deliberately reported as low until the system is calibrated against a representative, independently labelled dataset. Most current lexical and readability measurements are English-oriented; language is intentionally left undetermined, so non-English results should be treated as unsupported/experimental. Website analysis reports observable content and HTML-quality issues separately from builder fingerprints. An optional OpenRouter call can provide a second opinion for website findings.

These signals support human review; they do not prove who wrote content or establish that a website is good or bad. AI-detection methods can produce false positives and false negatives. A score alone cannot establish authorship.

## Technical stack

- Next.js App Router, React, and TypeScript
- Node.js 22 or newer
- npm and committed package lockfile
- Server-side API routes
- PDF text extraction with PDF.js
- DOCX extraction with Mammoth
- Client-side screenshot analysis
- Optional OpenRouter integration
- Shared JSON success/error response helpers
- Playwright end-to-end tests
- Vercel deployment

## Local development

Requirements: Node.js 22 or newer and npm.

```bash
git clone https://github.com/victorikaraoha23/Ai-slop-checker.git
cd Ai-slop-checker
npm ci
npm run dev
```

Open http://localhost:3000.

Optional environment variables:

| Variable | Purpose |
| --- | --- |
| `OPENROUTER_API_KEY` | Enables the optional AI second opinion |
| `OPENROUTER_MODEL` | Overrides the configured OpenRouter model |

Keep API keys in local environment configuration or your deployment provider. Never commit secrets.

## Verification

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
```

GitHub Actions runs the verification workflow on pushes to `main` and `Update`, and on pull requests targeting `main`. Inspect the actual workflow run to confirm results.

## Engineering documentation

See [docs/architecture.md](docs/architecture.md) for repository boundaries, API conventions, security requirements, verification expectations, change management, and the planned platform architecture.

## Attribution

The repository's method notes reference research published with [SlopTotal](https://github.com/pablocaeg/sloptotal), including short-text adjustment and builder-fingerprint research. This application is an independent implementation; it does not claim ownership of that upstream research.


## Persistent website scans

Website scans are queued through Upstash QStash in production and persisted in Neon PostgreSQL. The browser polls a private scan ID for crawl progress and retrieves the completed evidence-backed report. If the queue is busy or the page is reopened, the same scan can be resumed without creating a duplicate job. Page findings and report metadata are retained for 30 days; fetched HTML is not stored. Local development and protected Preview environments can run a bounded inline scan when QStash is not configured.


### JavaScript-rendered pages

Site scans can render up to three JavaScript application-shell pages through Cloudflare Browser Run. Each session is created with a hostname allowlist for the submitted site; browser requests are additionally restricted to same-host HTTP(S), standard ports, GET/HEAD, and robots-allowed paths. The app checks DNS before and after rendering, but Cloudflare's remote browser does not expose the socket-level IP pinning used by the static crawler. Treat this as a separate, managed-browser trust boundary and retain static HTML as the fallback. See browser-renderer/README.md for setup.
