import { NextRequest } from 'next/server';
import { analyzeText } from '@/lib/text/ensemble';
import { generateGatewayText } from '@/lib/ai-gateway';
import { clientIp, jsonErr, jsonOk, rateLimit } from '@/lib/api';

export const maxDuration = 30;

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_MULTIPART_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;
const MAX_EXTRACTED_TEXT = 100_000;

async function readBoundedBody(req: NextRequest, limit: number): Promise<Uint8Array | null> {
  if (!req.body) return null;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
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

/**
 * Extract text from a PDF using the pure-JS legacy build of pdf.js.
 * This is the Mozilla-recommended serverless path: no Web Worker and no
 * canvas, so it runs reliably in Node / Vercel functions (unlike the
 * default `pdf-parse` entry, which can resolve the browser build and
 * throw at runtime). Standard 14 fonts are used so no font files are
 * fetched.
 */
async function extractPdf(buf: Buffer): Promise<string> {
  const legacy = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const getDocument = (legacy as unknown as {
    getDocument: (o: { data: Uint8Array; useSystemFonts?: boolean; isEvalSupported?: boolean }) => {
      promise: Promise<{
        numPages: number;
        getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: Array<{ str?: string }> }>; cleanup?: () => Promise<void> | boolean }>;
        destroy?: () => Promise<void>;
      }>;
    };
  }).getDocument;
  const doc = await getDocument({ data: new Uint8Array(buf), useSystemFonts: true, isEvalSupported: false }).promise;
  const parts: string[] = [];
  try {
    const maxPages = Math.min(doc.numPages, 100);
    for (let p = 1; p <= maxPages; p++) {
      const page = await doc.getPage(p);
      try {
        const tc = await page.getTextContent();
        const remaining = MAX_EXTRACTED_TEXT - parts.join(' ').length;
        if (remaining <= 0) break;
        parts.push(tc.items.map((it) => ('str' in it ? it.str : '')).join(' ').slice(0, remaining));
      } finally {
        await page.cleanup?.();
      }
    }
    return parts.join('\n');
  } finally {
    await doc.destroy?.();
  }
}

/** Extract raw text from a .docx via mammoth. */
async function extractDocx(buf: Buffer): Promise<string> {
  const mammoth = await import('mammoth');
  const parsed = await mammoth.extractRawText({ buffer: buf });
  return parsed.value;
}

export async function POST(req: NextRequest) {
  try {
    const rate = await rateLimit(`docs:${clientIp(req)}`, 15);
    if (rate.unavailable) return jsonErr('Rate limiting service is temporarily unavailable.', 503);
    if (!rate.allowed) return jsonErr('Too many uploads. Try again in a minute.', 429);
    // Reject obviously oversized requests before multipart parsing. Content-Length
    // is advisory (clients may omit it), so also check the Blob size below.
    const contentLength = Number(req.headers.get('content-length') ?? 0);
    if (contentLength > MAX_MULTIPART_BYTES) {
      return jsonErr('Files over 8 MB are refused.', 413);
    }
    const boundedBody = await readBoundedBody(req, MAX_MULTIPART_BYTES);
    if (!boundedBody) return jsonErr('Files over 8 MB are refused.', 413);
    const bodyBuffer = boundedBody.buffer.slice(boundedBody.byteOffset, boundedBody.byteOffset + boundedBody.byteLength) as ArrayBuffer;
    const formRequest = new Request(req.url, { method: 'POST', headers: req.headers, body: bodyBuffer });
    const form = await formRequest.formData();
    const file = form.get('file');
    if (!(file instanceof Blob)) return jsonErr('Attach a file.');
    const name = (file as File).name ?? 'upload';
    if (file.size > MAX_UPLOAD_BYTES) {
      return jsonErr('Files over 8 MB are refused.', 413);
    }
    const buf = Buffer.from(await file.arrayBuffer());
    let text = '';
    if (/\.pdf$/i.test(name) || file.type === 'application/pdf') {
      try {
        text = (await extractPdf(buf)).slice(0, MAX_EXTRACTED_TEXT);
      } catch (error) {
        console.warn('[docs] PDF text extraction failed; trying visual fallback:', error instanceof Error ? error.name : 'unknown');
        text = '';
      }
    } else if (/\.docx$/i.test(name) || file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      text = (await extractDocx(buf)).slice(0, MAX_EXTRACTED_TEXT);
    } else if (/\.(txt|md|markdown)$/i.test(name) || file.type.startsWith('text/')) {
      text = buf.toString('utf8').slice(0, MAX_EXTRACTED_TEXT);
    } else {
      return jsonErr('Supports .pdf, .docx, .txt, .md only.');
    }
    if (text.replace(/\s+/g, ' ').trim().length < 50) {
      if (/\.pdf$/i.test(name) || file.type === 'application/pdf') {
        const pdfData = 'data:application/pdf;base64,' + buf.toString('base64');
        const vision = await generateGatewayText([
          {
            role: 'system',
            content: 'You are reviewing a scanned PDF document. Read the visible text from the PDF pages and assess clarity, specificity, repetition, unsupported claims, and writing quality. Do not infer whether a person or AI wrote it. If text is unreadable, say so. Keep the review concise and cite page numbers when the document makes them visible.',
          },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'This PDF has no usable text layer. Read the document visually and provide a grounded writing-quality review. Do not pretend to have extracted text that is not legible.' },
              { type: 'file', file: { filename: name, file_data: pdfData } },
            ],
          },
        ], { timeoutMs: 8_000, maxTokens: 360 });
        if (vision.status === 'available' && vision.content) {
          return jsonOk({
            filename: name,
            score: 0,
            verdict: 'Scanned PDF · AI visual review',
            confidence: 'low',
            enginesFlagged: 0,
            enginesTotal: 0,
            engines: [],
            paragraphs: [],
            wordCount: 0,
            aiAnalysis: vision.content,
            aiAnalysisStatus: vision.status,
            extractionMode: 'vision',
          });
        }
        return jsonErr(vision.status === 'not_configured'
          ? 'This PDF has no text layer. Configure Vercel AI Gateway to review scanned PDFs.'
          : 'This PDF has no readable text layer and its visual review is temporarily unavailable. Try a text-based PDF or DOCX.');
      }
      return jsonErr('Could not extract enough readable text from that file.');
    }
    const analysis = analyzeText(text);
    const ai = await generateGatewayText([
      { role: 'system', content: 'Review this document for writing quality, clarity, specificity, repetition, and unsupported claims. Do not infer whether a person or AI wrote it. Ground every observation in the extracted text and give practical improvements.' },
      { role: 'user', content: 'Document: ' + name + '\nHeuristic signals: ' + analysis.verdict + ', score ' + analysis.score + '/100, confidence ' + analysis.confidence + '.\nExtracted text sample:\n' + text.slice(0, 8_000) },
    ], { timeoutMs: 6_000, maxTokens: 240 });
    return jsonOk({ filename: name, ...analysis, aiAnalysis: ai.content, aiAnalysisStatus: ai.status, extractionMode: 'text' });
  } catch (err: unknown) {
    console.error('[docs] extraction failed:', err instanceof Error ? err.name : 'unknown');
    return jsonErr('Document analysis failed. Verify the file is valid and supported, then try again.', 500);
  }
}
