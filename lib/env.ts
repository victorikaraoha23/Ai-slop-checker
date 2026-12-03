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
export function getCloudflareBrowserRunConfig(source: Pick<NodeJS.ProcessEnv, 'CLOUDFLARE_ACCOUNT_ID' | 'CLOUDFLARE_API_TOKEN'> = process.env): CloudflareBrowserRunConfig | null {
  const accountId = source.CLOUDFLARE_ACCOUNT_ID?.trim();
  const apiToken = source.CLOUDFLARE_API_TOKEN?.trim();
  if (!accountId || !apiToken) return null;
  if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new Error('CLOUDFLARE_ACCOUNT_ID must be a 32-character Cloudflare account ID.');
  if (apiToken.length < 40 || apiToken.length > 200 || /\s/.test(apiToken)) throw new Error('CLOUDFLARE_API_TOKEN must be a valid server-side API token.');
  return { accountId, apiToken };
}
