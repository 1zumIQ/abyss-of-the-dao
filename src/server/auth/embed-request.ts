import 'server-only';

const MAX_EMBED_BOOTSTRAP_BODY_BYTES = 1024;

export type EmbedBootstrapRequest =
  | { ok: true; grant?: string }
  | { ok: false };

function supportedJsonContentType(value: string | null): boolean {
  if (!value) return false;
  return /^application\/json(?:\s*;\s*charset=(?:utf-8|"utf-8"))?$/iu.test(value);
}

async function readBoundedBody(request: Request): Promise<Uint8Array | null | 'too-large'> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_EMBED_BOOTSTRAP_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        return 'too-large';
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) return null;
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function parseEmbedBootstrapRequest(request: Request): Promise<EmbedBootstrapRequest> {
  const contentLength = request.headers.get('content-length');
  if (contentLength && /^\d+$/u.test(contentLength) && Number(contentLength) > MAX_EMBED_BOOTSTRAP_BODY_BYTES) {
    return { ok: false };
  }
  if (request.headers.get('content-encoding') && request.headers.get('content-encoding') !== 'identity') {
    return { ok: false };
  }
  let body: Awaited<ReturnType<typeof readBoundedBody>>;
  try {
    body = await readBoundedBody(request);
  } catch {
    return { ok: false };
  }
  if (body === 'too-large') return { ok: false };
  if (!body) return { ok: true };
  if (!supportedJsonContentType(request.headers.get('content-type'))) return { ok: false };
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    return { ok: false };
  }
  if (
    typeof value !== 'object'
    || value === null
    || Array.isArray(value)
    || Object.keys(value).length !== 1
    || !Object.hasOwn(value, 'grant')
    || typeof (value as { grant?: unknown }).grant !== 'string'
  ) return { ok: false };
  return { ok: true, grant: (value as { grant: string }).grant };
}
