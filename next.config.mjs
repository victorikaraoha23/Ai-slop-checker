/** @type {import('next').NextConfig} */

// Production CSP avoids eval; development retains it for the Next.js dev runtime.
const scriptPolicy = process.env.NODE_ENV === 'development'
  ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
  : "script-src 'self' 'unsafe-inline'";
const csp = [
  "default-src 'self'",
  scriptPolicy,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://image.thum.io",
  "connect-src 'self' https://openrouter.ai",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Keep these Node-only libs out of the webpack bundle so their Node
  // builds (not browser/worker builds) are used in serverless functions.
  // Keep Node-only document parsers external to server bundles.
  // `outputFileTracingIncludes` is required because pdf.js dynamically
  // imports its worker (`pdf.worker.mjs`) at runtime — Next's file tracer
  // cannot see that import, so the worker was absent from the deployed
  // bundle ("\"Cannot find module .../pdf.worker.mjs imported from .../pdf.mjs\"").
  serverExternalPackages: ['pdfjs-dist', 'mammoth', 'playwright-core'],
  outputFileTracingIncludes: {
    '/api/docs': ['node_modules/pdfjs-dist/**/*'],
    // Playwright resolves its browser registry through a runtime-computed
    // package path, which Next's file tracer cannot infer from CDP imports.
    // Include the small registry file required during module initialization.
    '/api/site': ['node_modules/playwright-core/browsers.json'],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'X-DNS-Prefetch-Control', value: 'off' },
        ],
      },
    ];
  },
};
export default nextConfig;
