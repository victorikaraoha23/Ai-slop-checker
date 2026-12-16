# Isolated, IP-pinned browser renderer

> **Security-first default:** Browserless Cloud integration is disabled by default because its remote browser socket cannot be pinned to our validated DNS address. This separate container is the intended JavaScript-rendering path once its deployment and end-to-end security checks are complete.

AI Slop Checker uses a separate Chromium service for JavaScript rendering. The service receives only a scan session ID, the requested URL, the validated hostname, the pinned public IP, and the applicable robots.txt rules. It does not receive database, queue, AI-provider, or Cloudflare credentials.

## Deploy the renderer

Requirements: a dedicated Linux host with Docker Compose v2, nftables, at least 1 GB of memory available to Chromium, and a stable HTTPS endpoint reachable by Vercel. For a host that also runs automation workloads, use at least 2 GB total RAM; a 1 GB micro VM is not a suitable shared host for Chromium.

1. Generate a private bearer token on the host: `openssl rand -hex 32`.
2. Create `browser-renderer/.env` with `BROWSER_RENDERER_TOKEN=<generated-token>`.
3. Create the stopped container and its dedicated bridge: `docker compose --env-file browser-renderer/.env -f browser-renderer/compose.yml create`. This creates the bridge without starting Chromium.
4. Install the host firewall policy as root: `sudo bash browser-renderer/renderer-firewall.sh apply`. This requires the Compose-created bridge `br-aislop-rend` to exist. Do not start the renderer before this step.
5. Verify the installed policy: `sudo bash browser-renderer/renderer-firewall.sh status`. The policy blocks renderer-initiated connections to host-local services, blocks non-public/special-purpose IPv4 and IPv6 destinations, and permits forwarded TCP egress only on ports 80 and 443. Docker's embedded DNS resolver remains available to containers; direct forwarded DNS and other protocols are not allowed.
6. Make the firewall policy persistent across host reboots using the host's existing nftables configuration-management mechanism. Include this table without flushing the host's entire ruleset, and ensure it is loaded before the renderer is started. Do not blindly enable a stock nftables service configuration that runs `flush ruleset`, because that can remove Docker-managed firewall rules. Reapply it after recreating the Docker network. Do not expose the renderer until the policy is installed and verified.
7. Start the renderer: `docker compose --env-file browser-renderer/.env -f browser-renderer/compose.yml up -d`.
8. Compose binds the service to `127.0.0.1:8787`; do not expose port 8787 directly to the public internet.
9. Put an HTTPS reverse proxy in front of that loopback port. For Caddy, add a dedicated site block such as `renderer.example.com { reverse_proxy 127.0.0.1:8787 }`. Keep bearer-token authentication enabled; HTTPS alone is not authentication.
10. Verify the public health endpoint returns `{"ok":true}` and that the service is reachable from Vercel.

The firewall is deliberately a host-level control: Docker Compose alone cannot enforce container egress policy. The supplied nftables rules are scoped to the dedicated renderer bridge and do not change the host's global firewall policy. Review them against the host's existing nftables/Docker configuration before applying. The rules do not replace cloud security groups, host hardening, or runtime verification. Do not commit the .env file or put the bearer token in a NEXT_PUBLIC_ variable.

To validate the rules without installing them, run `sudo bash browser-renderer/renderer-firewall.sh check`. To inspect them, run `sudo bash browser-renderer/renderer-firewall.sh status`. To remove only this project's table, run `sudo bash browser-renderer/renderer-firewall.sh remove`; removing it reopens the renderer's network paths and should only be done while the renderer is stopped.

## Integration status

This renderer is not yet integrated into the application; it does not currently read `BROWSER_RENDERER_URL` or `BROWSER_RENDERER_TOKEN`. Deploying this container alone will not enable JavaScript rendering. Integrate and test an authenticated client in `lib/site/render.ts` before configuring Vercel variables or routing production scans to this service. Keep remote Browserless disabled unless its unpinned-egress risk is explicitly accepted.

## Security controls

- The application resolves the submitted hostname with the static crawler's public-address validator and sends one selected IP to Chromium.
- Chromium maps only the requested hostname to that exact address; all other DNS names fail closed.
- The renderer rejects private/reserved pinned addresses, mismatched hosts, credentials, non-standard ports, and non-HTTP(S) URLs.
- Playwright routing permits only same-host HTTP(S), standard ports, GET/HEAD, and robots-allowed paths. Cross-host redirects and requests, WebSockets, WebRTC, WebTransport, downloads, and service workers are blocked.
- The same pinned IP is required for every rendered page in a scan. If the app's DNS resolution changes during the scan, rendering is rejected.
- A fresh browser context is used for each page. One browser process is reused only within the same scan session, hostname, and pinned IP.
- Rendering is limited to three pages per scan, a bounded application budget, 3.2 seconds per page, 600 KB of returned HTML, one active render per service, and a server-side hard deadline.
- The renderer runs as an unprivileged user, with a read-only container filesystem, a seccomp profile, bounded memory/CPU, and no application secrets in Chromium's environment.
- The dedicated host firewall blocks renderer traffic to host-local services and non-public/special-purpose destination ranges, and limits forwarded egress to TCP ports 80 and 443.

The static crawler continues to use socket-level DNS pinning independently. The self-hosted renderer applies Chromium host-resolver rules to the validated address. The firewall policy must be installed on the actual host; CI syntax validation does not prove host-level enforcement or persistence. Retain the adversarial tests and perform host-level egress tests before integrating this service.

> **Security status:** Browserless Cloud is not equivalent to this renderer. The application can validate DNS locally, but it cannot pin Browserless Cloud's remote browser socket to that IP. The active Browserless integration is therefore disabled by default. Re-enabling it requires the explicit `BROWSERLESS_ALLOW_UNPINNED_EGRESS=true` acknowledgement and accepts residual SSRF/DNS-rebinding risk. Do not use that opt-in for arbitrary public user-submitted URLs.

## Operations

Check health at `/health`. Review container logs with `docker compose -f browser-renderer/compose.yml logs --tail=100`. Restart after updates with `docker compose --env-file browser-renderer/.env -f browser-renderer/compose.yml up -d --build`.
