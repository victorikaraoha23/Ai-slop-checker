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

export function getOpenRouterConfig(
  source: NodeJS.ProcessEnv = process.env,
): OpenRouterConfig | null {
  const apiKey = source.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return null;

  const model = source.OPENROUTER_MODEL?.trim() || 'meta-llama/llama-3.3-70b-instruct:free';
  if (model.length > 160 || /\s/.test(model)) {
    throw new Error('OPENROUTER_MODEL must be a model identifier without whitespace.');
  }

  return { apiKey, model };
}


export interface BrowserRendererConfig {
  url: string;
  token: string;
}

export function getBrowserRendererConfig(
  source: NodeJS.ProcessEnv = process.env,
): BrowserRendererConfig | null {
  const rawUrl = source.BROWSER_RENDERER_URL?.trim();
  const token = source.BROWSER_RENDERER_TOKEN?.trim();
  if (!rawUrl || !token || token.length < 32) return null;
  const parsed = new URL(rawUrl);
  const localHttp = parsed.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname.replace(/^\[|\]$/g, ''));
  if (
    (parsed.protocol !== 'https:' && !localHttp) ||
    parsed.username || parsed.password || parsed.search || parsed.hash
  ) {
    throw new Error('BROWSER_RENDERER_URL must be an HTTPS base URL (HTTP is allowed only for localhost).');
  }
  parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  return { url: parsed.toString().replace(/\/$/, ''), token };
}
