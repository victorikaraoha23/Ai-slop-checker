import { NextRequest } from 'next/server';
import { clientIp, jsonErr, jsonOk, rateLimit } from '@/lib/api';
import { generateGatewayText } from '@/lib/ai-gateway';

export const runtime = 'nodejs';
export const maxDuration = 20;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_MULTIPART_BYTES = MAX_IMAGE_BYTES + 64 * 1024;

function matchesImageSignature(bytes: Uint8Array, mime: string): boolean {
  if (mime === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === 'image/png') return bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  if (mime === 'image/webp') return bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
  return false;
}

async function readBoundedBody(req: NextRequest): Promise<Uint8Array | null> {
  if (!req.body) return null;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_MULTIPART_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function POST(req: NextRequest) {
  try {
    const rate = await rateLimit('image:' + clientIp(req), 8);
    if (rate.unavailable) return jsonErr('Rate limiting service is temporarily unavailable.', 503);
    if (!rate.allowed) return jsonErr('Too many image reviews. Try again in a minute.', 429);

    const length = Number(req.headers.get('content-length') ?? 0);
    if (Number.isFinite(length) && length > MAX_MULTIPART_BYTES) return jsonErr('Image is too large. Try a smaller screenshot.', 413);
    const boundedBody = await readBoundedBody(req);
    if (!boundedBody) return jsonErr('Image is too large. Try a smaller screenshot.', 413);
    const bodyBuffer = boundedBody.buffer.slice(boundedBody.byteOffset, boundedBody.byteOffset + boundedBody.byteLength) as ArrayBuffer;
    const formRequest = new Request(req.url, { method: 'POST', headers: req.headers, body: bodyBuffer });
    const form = await formRequest.formData();
    const file = form.get('file');
    if (!(file instanceof Blob)) return jsonErr('Attach a screenshot to review.');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      return jsonErr('Supports JPEG, PNG and WebP screenshots only.');
    }
    if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
      return jsonErr('Image is too large. Try a smaller screenshot.', 413);
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    if (!matchesImageSignature(bytes, file.type)) return jsonErr('The uploaded file does not match its declared image format.');
    const dataUrl = 'data:' + file.type + ';base64,' + bytes.toString('base64');
    const result = await generateGatewayText([
      {
        role: 'system',
        content: 'You are a senior product designer auditing a website screenshot. Evaluate hierarchy, readability, spacing, contrast, consistency, navigation, responsive clues, trust, and conversion clarity. Do not infer hidden functionality or claim to know the underlying code. Separate visible evidence from interpretation. Give a concise assessment and up to five specific improvements. Do not label a design AI-generated based on appearance alone.',
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Review this website screenshot. Describe only what is visible and give prioritized, concrete improvements.' },
          { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } },
        ],
      },
    ], { timeoutMs: 8_000, maxTokens: 360 });
    return jsonOk({ aiAnalysis: result.content, aiAnalysisStatus: result.status });
  } catch (error) {
    console.error('[image] review failed:', error instanceof Error ? error.name : 'unknown');
    return jsonErr('The screenshot could not be reviewed. Please try again.', 500);
  }
}
