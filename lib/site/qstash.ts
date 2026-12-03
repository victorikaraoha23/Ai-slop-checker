import { Receiver } from '@upstash/qstash';

export async function verifyQStashRequest(request: Request): Promise<{ body: string; verified: boolean; configured: boolean }> {
  const currentSigningKey = process.env.QSTASH_CURRENT_SIGNING_KEY;
  const nextSigningKey = process.env.QSTASH_NEXT_SIGNING_KEY;
  if (!currentSigningKey || !nextSigningKey) {
    return { body: '', verified: false, configured: false };
  }
  const signature = request.headers.get('upstash-signature');
  if (!signature) return { body: '', verified: false, configured: true };
  const body = await request.text();
  try {
    const receiver = new Receiver({ currentSigningKey, nextSigningKey });
    const verified = await receiver.verify({ signature, body, url: request.url });
    return { body, verified, configured: true };
  } catch {
    return { body: '', verified: false, configured: true };
  }
}
