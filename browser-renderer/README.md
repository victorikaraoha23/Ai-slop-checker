# Isolated site-renderer service

This service runs untrusted website JavaScript outside the Next.js/Vercel application process. It has no access to the application's Neon, QStash, OpenRouter, or Upstash credentials.

## Deploy on the Oracle VM

The service binds only to 127.0.0.1:8787 on the VM. Put it behind the existing HTTPS reverse proxy; do not expose port 8787 directly to the public internet.

1. Generate a strong token and save it in a private environment file:
   export BROWSER_RENDERER_TOKEN="$(openssl rand -hex 32)"
   printf 'BROWSER_RENDERER_TOKEN=%s\n' "$BROWSER_RENDERER_TOKEN" > browser-renderer/.env
   chmod 600 browser-renderer/.env
2. Start the service:
   docker compose --env-file browser-renderer/.env -f browser-renderer/compose.yml up -d --build.
3. Configure the existing reverse proxy with a dedicated HTTPS hostname such as renderer.agentschat.space, forwarding to the service's loopback port 8787. For a host-installed Caddy instance, the site block is:

   renderer.agentschat.space {
       reverse_proxy 127.0.0.1:8787
   }

   If the reverse proxy itself runs in Docker, connect it to the renderer container through a private Docker network rather than forwarding the public port.

Verify the proxy endpoint with curl -fsS https://renderer.agentschat.space/health.

The health endpoint is intentionally unauthenticated and returns only a small health response. The /render endpoint requires the bearer token.

## Configure Vercel

Set these as sensitive server-only environment variables for Production and Preview:

- BROWSER_RENDERER_URL=https://renderer.agentschat.space
- BROWSER_RENDERER_TOKEN — the same 64-character token generated on the VM

Redeploy after setting the variables. Until both values are present, site scans continue using static HTML only.

## Security boundaries

- The container runs as the non-root pwuser account with Chromium's sandbox enabled and the version-matched Microsoft Playwright v1.65.2 seccomp profile (plus pkey_mprotect); the app's secrets are never passed to the browser process. The upstream profile is at https://github.com/microsoft/playwright/blob/v1.65.2/utils/docker/seccomp_profile.json.
- The app resolves and validates the target hostname first, then sends the pinned public IP. The browser maps only that hostname to the pinned IP and fails DNS resolution for other hostnames.
- Browser requests are limited to same-host HTTP(S), standard ports, GET/HEAD, and robots-allowed paths. Third-party requests, WebSockets, service workers, downloads, and state-changing methods are blocked.
- The renderer handles one active page at a time and keeps one browser process only within a single scan session and host/IP pair. Each page gets a fresh browser context; the app closes the session after the crawl and the service also expires idle sessions.
- Request size, rendered HTML size, navigation duration, memory and CPU are bounded. Raw HTML is returned to the app for in-memory analysis and is not stored by the service.
- Keep the service behind HTTPS and bearer authentication. Do not expose its container port directly.
