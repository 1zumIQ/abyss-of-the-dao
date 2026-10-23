export type BoundedRequestBody = Uint8Array<ArrayBuffer> | null | 'too-large';

export function contentLengthExceedsLimit(value: string | null, maxBytes: number): boolean {
  if (!value || !/^\d+$/u.test(value.trim())) return false;
  try {
    return BigInt(value.trim()) > BigInt(maxBytes);
  } catch {
    return false;
  }
}

export function hasIdentityContentEncoding(value: string | null): boolean {
  return value == null || value.trim().toLowerCase() === 'identity';
}

export async function readBoundedRequestBody(
  request: Readonly<{ body: ReadableStream<Uint8Array> | null }>,
  maxBytes: number,
): Promise<BoundedRequestBody> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      byteLength += value.byteLength;
      if (byteLength > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return 'too-large';
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (byteLength === 0) return null;
  const body = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export function parseUtf8Json(body: Uint8Array): unknown {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) as unknown;
}

const JSON_CONTENT_TYPE = /^application\/json(?:\s*;\s*charset=(?:utf-8|"utf-8"))?$/iu;

/**
 * Reads a bounded, identity-encoded `application/json` UTF-8 body. Returns
 * `undefined` when any precondition fails, which no JSON document produces.
 */
export async function readJsonRequestBody(request: Request, maxBytes: number): Promise<unknown> {
  if (
    contentLengthExceedsLimit(request.headers.get('content-length'), maxBytes)
    || !hasIdentityContentEncoding(request.headers.get('content-encoding'))
    || !JSON_CONTENT_TYPE.test(request.headers.get('content-type') ?? '')
  ) return undefined;
  try {
    const body = await readBoundedRequestBody(request, maxBytes);
    return body && body !== 'too-large' ? parseUtf8Json(body) : undefined;
  } catch {
    return undefined;
  }
}

export function normalizeOrigin(value: string | undefined): string | undefined {
  if (!value) return undefined;

  try {
    return new URL(value.trim()).origin;
  } catch {
    return undefined;
  }
}

export function parseOriginList(value: string | undefined): string[] {
  const origins = new Set<string>();

  for (const item of value?.split(',') ?? []) {
    const origin = normalizeOrigin(item);
    if (origin) origins.add(origin);
  }

  return [...origins];
}
