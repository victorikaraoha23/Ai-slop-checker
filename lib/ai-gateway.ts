import { readBoundedJsonResponse } from '@/lib/api';
import { getAiGatewayConfig } from '@/lib/env';
import { getVercelOidcToken } from '@vercel/oidc';

export type GatewayStatus = 'available' | 'not_configured' | 'timed_out' | 'provider_error' | 'invalid_response';
export type GatewayMessage = {
  role: 'system' | 'user';
  content: string | Array<Record<string, unknown>>;
};
export interface GatewayTextResult {
  status: GatewayStatus;
  content: string | null;
  model?: string;
}

const ENDPOINT = 'https://ai-gateway.vercel.sh/v1/chat/completions';

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 429 || status >= 500;
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

/**
 * Small OpenAI-compatible client for Vercel AI Gateway.
 * Vercel deployments can authenticate with OIDC; local/non-Vercel
 * environments use AI_GATEWAY_API_KEY. No provider SDK or provider key is
 * required in application code.
 */
export async function generateGatewayText(
  messages: GatewayMessage[],
  options: { maxTokens?: number; timeoutMs?: number } = {},
): Promise<GatewayTextResult> {
  let config: ReturnType<typeof getAiGatewayConfig>;
  try {
    config = getAiGatewayConfig();
  } catch {
    return { status: 'provider_error', content: null };
  }
  let token = config.token;
  if (!token) {
    try {
      // Reads the current x-vercel-oidc-token request header in Vercel Functions
      // and VERCEL_OIDC_TOKEN in local Vercel development. Resolve per request
      // because the platform rotates these short-lived credentials.
      token = await getVercelOidcToken();
    } catch {
      return { status: 'not_configured', content: null };
    }
  }
  if (!token?.trim()) return { status: 'not_configured', content: null };

  const models = [config.model, config.fallbackModel].filter((value, index, list) =>
    Boolean(value) && list.indexOf(value) === index,
  );
  let lastStatus: GatewayStatus = 'provider_error';

  for (let index = 0; index < models.length; index++) {
    const model = models[index];
    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method: 'POST',
        signal: AbortSignal.timeout(options.timeoutMs ?? 7_000),
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages,
          max_tokens: options.maxTokens ?? 420,
          providerOptions: { gateway: { disallowPromptTraining: true } },
        }),
      });
    } catch (error) {
      lastStatus = isTimeout(error) ? 'timed_out' : 'provider_error';
      if (index < models.length - 1) continue;
      return { status: lastStatus, content: null };
    }

    if (!response.ok) {
      lastStatus = 'provider_error';
      if (index < models.length - 1 && isRetryableStatus(response.status)) continue;
      return { status: lastStatus, content: null };
    }

    try {
      const payload = await readBoundedJsonResponse(response) as {
        choices?: Array<{ message?: { content?: unknown } }>;
      };
      const output = payload?.choices?.[0]?.message?.content;
      const normalizedOutput = typeof output === 'string'
        ? output
        : Array.isArray(output)
          ? output.map((part) => part && typeof part === 'object' && 'text' in part && typeof part.text === 'string' ? part.text : '').join(' ')
          : '';
      if (!normalizedOutput) {
        lastStatus = 'invalid_response';
        if (index < models.length - 1) continue;
        return { status: lastStatus, content: null };
      }
      const content = normalizedOutput.trim().slice(0, 4_000);
      if (content.length < 30) {
        lastStatus = 'invalid_response';
        if (index < models.length - 1) continue;
        return { status: lastStatus, content: null };
      }
      return { status: 'available', content, model };
    } catch (error) {
      lastStatus = isTimeout(error) ? 'timed_out' : 'invalid_response';
      if (index < models.length - 1) continue;
      return { status: lastStatus, content: null };
    }
  }

  return { status: lastStatus, content: null };
}
