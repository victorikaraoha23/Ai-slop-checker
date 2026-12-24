/**
 * Centralized, server-only environment access.
 *
 * Gateway model configuration is always available with safe defaults; its
 * rotating Vercel OIDC token is resolved at request time by lib/ai-gateway.
 */
export interface AiGatewayConfig {
  token: string | null;
  model: string;
  fallbackModel: string;
}

export function getAiGatewayConfig(source: NodeJS.ProcessEnv = process.env): AiGatewayConfig {
  const token = source.AI_GATEWAY_API_KEY?.trim() || source.VERCEL_OIDC_TOKEN?.trim() || null;
  const model = source.AI_GATEWAY_MODEL?.trim() || 'alibaba/qwen3.7-flash';
  const fallbackModel = source.AI_GATEWAY_FALLBACK_MODEL?.trim() || 'openai/gpt-5-nano';
  for (const [name, value] of [['AI_GATEWAY_MODEL', model], ['AI_GATEWAY_FALLBACK_MODEL', fallbackModel]] as const) {
    if (value.length > 160 || !/^[a-z0-9._-]+\/[a-z0-9._-]+$/i.test(value)) {
      throw new Error(name + ' must be a provider/model identifier.');
    }
  }
  return { token, model, fallbackModel };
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
