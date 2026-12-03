# Active Context

## Current state (2026-10-13, v2)
- 4-tab forensic lab live: Site URL, AI Text, Document, Screenshot.
- 8-engine original text ensemble + calibrated bands + heatmap + quick score.
- Verified builder fingerprints (Lovable, v0, Bolt, Base44, Replit, Same, Create).
- 5 API routes: /api/site, /api/text, /api/docs, /api/check, /api/roast.
- Build green, 14/14 smoke tests pass, homepage verified live on :5173.
- OPENROUTER_API_KEY is set (Vercel MCP connected); roast endpoint ready.
- Pending: commit + push, Vercel deploy.



## Current state (2026-12-03)
- Phase 2 Step 5 merged to production: /api/site runs bounded whole-site crawling and aggregates findings across pages.
- Phase 2 Step 6 in progress: dedicated Neon project ai-slop-checker created in the Vikara free organization; production and preview branches provisioned.
- Neon schema migrations for site_scans, site_scan_pages, site_scan_events, and worker leases applied to the production branch after temporary-branch verification.
- Vercel Production has server-only DATABASE_URL, QStash token/signing keys, and canonical app URL; Preview has an isolated Neon branch DATABASE_URL.
- QStash is on the existing free US region; no paid plan change was made.
- Implementation in progress: durable queue publishing, signed worker endpoint, progress/status polling, report/page persistence, retry leases, and expiry cleanup.
