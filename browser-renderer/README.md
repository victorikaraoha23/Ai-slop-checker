# Isolated, IP-pinned browser renderer

> **Not the active provider:** the application currently uses Browserless for the initial managed-browser phase. This separate container is retained as the stricter, self-hosted alternative because it supports pinned-IP Chromium host resolution. Its deployment instructions below do not configure the active Browserless integration.

AI Slop Checker uses a separate Chromium service for JavaScript rendering. The service receives only a scan session ID, the requested URL, the validated hostname, the pinned public IP, and the applicable robots.txt rules. It does not receive database, queue, AI-provider, or Cloudflare credentials.

## Deploy the renderer

Requirements: a Linux host with Docker Compose, at least 1 GB of memory available to Chromium, and a stable HTTPS endpoint reachable by Vercel. For a host that also runs automation workloads, use at least 2 GB total RAM; a 1 GB micro VM is not a suitable shared host for Chromium.

1. Generate a private bearer token on the host: `openssl rand -hex 32`.
2. Create `browser-renderer/.env` with `BROWSER_RENDERER_TOKEN=<generated-token>`.
3. Start the service: `docker compose --env-file browser-renderer/.env -f browser-renderer/compose.yml up -d --build`.
4. Compose binds the service to `127.0.0.1:8787`; do not expose port 8787 directly to the public internet.
5. Put an HTTPS reverse proxy in front of that loopback port. For Caddy, add a dedicated site block such as `renderer.example.com { reverse_proxy 127.0.0.1:8787 }`. Keep bearer-token authentication enabled; HTTPS alone is not authentication.
6. Verify the public health endpoint returns `{"ok":true}` and that the service is reachable from Vercel.

Do not commit the .env file or put the bearer token in a NEXT_PUBLIC_ variable. Restrict the renderer hostname at the host firewall to the extent practical. The service must not be exposed without its bearer token.

## Integration status

This renderer is not the application's active provider. The application currently uses Browserless CDP; it does not read `BROWSER_RENDERER_URL` or `BROWSER_RENDERER_TOKEN`. Deploying this container alone will not change application behavior. Re-integrate and test an authenticated client in `lib/site/render.ts` before configuring any Vercel variables or routing production scans to this service. Keep the Browserless path unchanged until that alternative has passed the full security and integration suite.

## Security controls

- The application resolves the submitted hostname with the static crawler's public-address validator and sends one selected IP to Chromium.
- Chromium maps only the requested hostname to that exact address; all other DNS names fail closed.
- The renderer rejects private/reserved pinned addresses, mismatched hosts, credentials, non-standard ports, and non-HTTP(S) URLs.
- Playwright routing permits only same-host HTTP(S), standard ports, GET/HEAD, and robots-allowed paths. Cross-host redirects and requests, WebSockets, WebRTC, WebTransport, downloads, and service workers are blocked.
- The same pinned IP is required for every rendered page in a scan. If the app's DNS resolution changes during the scan, rendering is rejected.
- A fresh browser context is used for each page. One browser process is reused only within the same scan session, hostname, and pinned IP.
- Rendering is limited to three pages per scan, a seven-second application budget, 3.2 seconds per page, 600 KB of returned HTML, one active render per service, and a server-side hard deadline.
- The renderer runs as an unprivileged user, with a read-only container filesystem, a seccomp profile, bounded memory/CPU, and no application secrets in Chromium's environment.

The static crawler continues to use socket-level DNS pinning independently. This isolated renderer applies Chromium host-resolver rules to the validated address; keep the service and host firewall patched and retain the adversarial tests in CI.

> **Security status:** Browserless Cloud is not equivalent to this renderer. The application can validate DNS locally, but it cannot pin Browserless Cloud's remote browser socket to that IP. The active Browserless integration is therefore disabled by default. Re-enabling it requires the explicit `BROWSERLESS_ALLOW_UNPINNED_EGRESS=true` acknowledgement and accepts residual SSRF/DNS-rebinding risk. Do not use that opt-in for arbitrary public user-submitted URLs.

## Operations

Check health at `/health`. Review container logs with `docker compose -f browser-renderer/compose.yml logs --tail=100`. Restart after updates with `docker compose --env-file browser-renderer/.env -f browser-renderer/compose.yml up -d --build`.
