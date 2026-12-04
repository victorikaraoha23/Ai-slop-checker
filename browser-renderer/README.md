# Cloudflare Browser Run renderer

AI Slop Checker uses Cloudflare Browser Run for isolated JavaScript rendering. This replaces the requirement to operate a dedicated Chromium Docker host; Oracle is not required.

## Cloudflare setup

1. In Cloudflare, create an API token with **Browser Rendering - Edit** permission scoped to the account that owns the Browser Run service.
2. Copy the account ID and token into Vercel as server-only environment variables:
   - \`CLOUDFLARE_ACCOUNT_ID\`
   - \`CLOUDFLARE_API_TOKEN\`
3. Configure both variables for Production and Preview, then redeploy.

Do not use the Global API Key. Do not expose the token with a \`NEXT_PUBLIC_\` prefix or commit it to the repository.

The connected Cloudflare MCP session can create and close Browser Run sessions, but its OAuth connection cannot create user API tokens. The token therefore needs to be created in the Cloudflare dashboard. The app needs only the Browser Rendering Edit permission; it does not need Workers, DNS, or account-administration permissions.

## Runtime behavior

- The app creates a Browser Run CDP session only when a page is identified as a JavaScript application shell.
- Each session is restricted by Cloudflare guardrails to the submitted hostname.
- Playwright request routing also blocks cross-host requests, non-standard ports, non-GET/HEAD methods, robots-disallowed paths, WebSockets, WebRTC, WebTransport, downloads, and service workers.
- One session is reused for up to three pages in a scan and closed after the crawl.
- The renderer is limited to a seven-second scan budget, 3.2 seconds per navigation, and 600 KB of returned HTML.
- Browser Run runs outside the Vercel application process and receives no application database, queue, AI, or rate-limit credentials.

## DNS and SSRF boundary

The application validates the target hostname with the existing public-address resolver before starting a browser session and checks it again after rendering. A changed IP causes the rendered result to be discarded.

Cloudflare Browser Run does not expose the socket-level DNS pinning used by the static crawler. Its session guardrails restrict hostnames, not the exact resolved IP address. This means the managed browser integration has a different DNS-rebinding threat model from the existing static fetcher. Keep scans bounded, retain hostname guardrails, and run adversarial SSRF tests before broad public launch. If exact IP pinning is a hard requirement, use a renderer with a controlled outbound proxy rather than weakening the static fetcher.

## Quotas

Browser Run is available on Free and Paid Cloudflare plans, but browser-time and concurrency limits differ by plan. Check the current [Browser Run limits](https://developers.cloudflare.com/browser-run/limits/) and [pricing](https://developers.cloudflare.com/browser-run/pricing/) before increasing scan volume. The app renders at most three pages per scan and only attempts rendering when the initial HTML looks like an application shell.
