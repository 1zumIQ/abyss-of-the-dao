import 'server-only';

import { z } from 'zod';

export const WORKSHOP_API_NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'private, no-store',
  'Vercel-CDN-Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
} satisfies Readonly<Record<string, string>>);

export const WORKSHOP_API_JSON_MAX_BYTES = 64 * 1024;

export const workshopApiJsonErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
]);

export type WorkshopApiJsonErrorCode = z.infer<
  typeof workshopApiJsonErrorCodeSchema
>;

export type ParsedWorkshopJson<Value> =
  | Readonly<{ ok: true; value: Value }>
  | Readonly<{
    ok: false;
    code: WorkshopApiJsonErrorCode;
    status: 400 | 413 | 415;
  }>;

function hasSupportedJsonContentType(value: string | null): boolean {
  if (!value) return false;
  const parts = value.split(';');
  if (parts.shift()?.trim().toLowerCase() !== 'application/json') return false;
  for (const parameter of parts) {
    const separator = parameter.indexOf('=');
    if (separator <= 0) return false;
    const name = parameter.slice(0, separator).trim().toLowerCase();
    const rawValue = parameter.slice(separator + 1).trim();
    const normalizedValue = rawValue.startsWith('"') && rawValue.endsWith('"')
      ? rawValue.slice(1, -1)
      : rawValue;
    if (name !== 'charset' || normalizedValue.toLowerCase() !== 'utf-8') return false;
  }
  return true;
}

function contentLengthExceedsLimit(value: string | null): boolean {
  if (!value || !/^\d+$/u.test(value.trim())) return false;
  try {
    return BigInt(value.trim()) > BigInt(WORKSHOP_API_JSON_MAX_BYTES);
  } catch {
    return false;
  }
}

async function readBoundedBody(request: Request): Promise<Uint8Array | null | 'too-large'> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > WORKSHOP_API_JSON_MAX_BYTES) {
        // A cloned Request body is backed by a tee. Awaiting cancellation of one
        // branch may wait for the untouched original branch, so signal it without
        // blocking the bounded parser's rejection path.
        void reader.cancel().catch(() => undefined);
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

export async function parseWorkshopJson<Value>(
  request: Request,
  schema: z.ZodType<Value>,
): Promise<ParsedWorkshopJson<Value>> {
  const contentEncoding = request.headers.get('content-encoding');
  if (contentEncoding !== null && contentEncoding.trim().toLowerCase() !== 'identity') {
    return { ok: false, code: 'UNSUPPORTED_MEDIA_TYPE', status: 415 };
  }
  if (!hasSupportedJsonContentType(request.headers.get('content-type'))) {
    return { ok: false, code: 'UNSUPPORTED_MEDIA_TYPE', status: 415 };
  }
  if (contentLengthExceedsLimit(request.headers.get('content-length'))) {
    return { ok: false, code: 'PAYLOAD_TOO_LARGE', status: 413 };
  }

  let body: Uint8Array | null | 'too-large';
  try {
    // Decode a clone so callers may still pass the original request to an SDK
    // that authenticates the raw body bytes.
    body = await readBoundedBody(request.clone());
  } catch {
    return { ok: false, code: 'INVALID_REQUEST', status: 400 };
  }
  if (body === 'too-large') {
    return { ok: false, code: 'PAYLOAD_TOO_LARGE', status: 413 };
  }
  if (!body) return { ok: false, code: 'INVALID_REQUEST', status: 400 };

  try {
    const parsed = schema.safeParse(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)),
    );
    if (!parsed.success) {
      return { ok: false, code: 'INVALID_REQUEST', status: 400 };
    }
    return { ok: true, value: parsed.data };
  } catch {
    return { ok: false, code: 'INVALID_REQUEST', status: 400 };
  }
}

const emptyQueryParametersSchema = z.array(
  z.tuple([z.string(), z.string()]),
).max(0);

export function hasNoQueryParameters(request: Request): boolean {
  return emptyQueryParametersSchema.safeParse(
    Array.from(new URL(request.url).searchParams.entries()),
  ).success;
}
