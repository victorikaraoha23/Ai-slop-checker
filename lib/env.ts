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
