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
export interface CloudflareBrowserRunConfig {
  accountId: string;
  apiToken: string;
}
export function getCloudflareBrowserRunConfig(source: Record<string, string | undefined> = process.env): CloudflareBrowserRunConfig | null {
  const accountId = source.CLOUDFLARE_ACCOUNT_ID?.trim();
  const apiToken = source.CLOUDFLARE_API_TOKEN?.trim();
  if (!accountId || !apiToken) return null;
  if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new Error('CLOUDFLARE_ACCOUNT_ID must be a 32-character Cloudflare account ID.');
  if (apiToken.length < 40 || apiToken.length > 200 || /\s/.test(apiToken)) throw new Error('CLOUDFLARE_API_TOKEN must be a valid server-side API token.');
  return { accountId, apiToken };
}

export interface BrowserRendererConfig {
  baseUrl: string;
  token: string;
}

export function getBrowserRendererConfig(
  source: Record<string, string | undefined> = process.env,
): BrowserRendererConfig | null {
  const rawUrl = source.BROWSER_RENDERER_URL?.trim();
  const token = source.BROWSER_RENDERER_TOKEN?.trim();
  if (!rawUrl || !token) return null;
  if (token.length < 32 || token.length > 256 || /\\s/.test(token)) {
    throw new Error('BROWSER_RENDERER_TOKEN must contain 32–256 non-whitespace characters.');
  }
  let url: URL;
  try { url = new URL(rawUrl); } catch { throw new Error('BROWSER_RENDERER_URL must be a valid HTTPS URL.'); }
  const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname.toLowerCase());
  if (
    (url.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && localHost && url.protocol === 'http:')) ||
    url.username || url.password || url.search || url.hash
  ) {
    throw new Error('BROWSER_RENDERER_URL must use HTTPS and must not contain credentials, query parameters, or a fragment.');
  }
  return { baseUrl: url.toString().replace(/\\/+$/, ''), token };
}
