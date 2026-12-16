/**
 * Centralized, server-only environment access.
 *
 * Optional integrations return null when not configured. Required settings
 * should use explicit getters that fail with a safe, actionable message.
 */
export interface OpenRouterConfig {
  apiKey: string;
  model: string;
}
export function getOpenRouterConfig(source: NodeJS.ProcessEnv = process.env): OpenRouterConfig | null {
  const apiKey = source.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return null;
  const model = source.OPENROUTER_MODEL?.trim() || 'meta-llama/llama-3.3-70b-instruct:free';
  if (model.length > 160 || /\s/.test(model)) throw new Error('OPENROUTER_MODEL must be a model identifier without whitespace.');
  return { apiKey, model };
}
export interface BrowserlessConfig {
  token: string;
  endpoint: string;
  region: 'london' | 'amsterdam' | 'sfo';
}

const BROWSERLESS_ENDPOINTS = {
  london: 'production-lon.browserless.io',
  amsterdam: 'production-ams.browserless.io',
  sfo: 'production-sfo.browserless.io',
} as const;

export function getBrowserlessConfig(
  source: Record<string, string | undefined> = process.env,
): BrowserlessConfig | null {
  // Browserless Cloud controls the remote browser's DNS resolution. Our local
  // DNS validation cannot pin that remote socket, so enabling this integration
  // requires an explicit acknowledgement of the residual SSRF/rebinding risk.
  if (source.BROWSERLESS_ALLOW_UNPINNED_EGRESS !== 'true') return null;
  const token = source.BROWSERLESS_TOKEN?.trim();
  if (!token) return null;
  if (token.length < 16 || token.length > 256 || /\s/.test(token))
    throw new Error('BROWSERLESS_TOKEN must be a valid server-side API token.');
  const regionValue = source.BROWSERLESS_REGION?.trim().toLowerCase() || 'london';
  if (!Object.prototype.hasOwnProperty.call(BROWSERLESS_ENDPOINTS, regionValue))
    throw new Error('BROWSERLESS_REGION must be london, amsterdam, or sfo.');
  const region = regionValue as keyof typeof BROWSERLESS_ENDPOINTS;
  return { token, region, endpoint: BROWSERLESS_ENDPOINTS[region] };
}
