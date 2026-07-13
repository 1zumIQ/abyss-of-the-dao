import 'server-only';

import {
  APPLAUSE_MAX_BATCH_DELTA,
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseErrorCode,
  type ApplausePostRequest,
} from '../../applause/contracts';
import { getActiveApplauseCharacterById } from '../../applause/registry';

const MAX_BODY_BYTES = 4096;
const MAX_CHARACTERS_PER_BATCH = 50;
const MAX_DELTA_PER_CHARACTER = 100;

type RequestFailure = {
  ok: false;
  status: 400 | 413 | 415;
  code: Extract<ApplauseErrorCode, 'INVALID_REQUEST' | 'PAYLOAD_TOO_LARGE' | 'UNSUPPORTED_MEDIA_TYPE'>;
};

export type ParsedApplausePostRequest =
  | { ok: true; value: ApplausePostRequest; totalDelta: number }
  | RequestFailure;

function failure(
  status: RequestFailure['status'],
  code: RequestFailure['code'],
): RequestFailure {
  return { ok: false, status, code };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === expected.length && keys.every((key) => expected.includes(key));
}

function isSupportedContentType(value: string | null): boolean {
  if (!value) return false;
  const parts = value.split(';');
  if (parts.shift()?.trim().toLowerCase() !== 'application/json') return false;

  for (const part of parts) {
    const separator = part.indexOf('=');
    if (separator <= 0) return false;
    const key = part.slice(0, separator).trim().toLowerCase();
    let parameterValue = part.slice(separator + 1).trim();
    if (!key || !parameterValue) return false;
    if (parameterValue.startsWith('"') || parameterValue.endsWith('"')) {
      if (!(parameterValue.startsWith('"') && parameterValue.endsWith('"') && parameterValue.length >= 2)) {
        return false;
      }
      parameterValue = parameterValue.slice(1, -1);
    }
    if (key === 'charset' && parameterValue.toLowerCase() !== 'utf-8') return false;
  }
  return true;
}

function isSupportedContentEncoding(value: string | null): boolean {
  return value == null || value.trim().toLowerCase() === 'identity';
}

function contentLengthExceedsLimit(value: string | null): boolean {
  if (!value || !/^\d+$/.test(value.trim())) return false;
  try {
    return BigInt(value.trim()) > BigInt(MAX_BODY_BYTES);
  } catch {
    return false;
  }
}

async function readBoundedBody(request: Request): Promise<Uint8Array | 'too-large' | null> {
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
      if (byteLength > MAX_BODY_BYTES) {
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

export async function parseApplausePostRequest(request: Request): Promise<ParsedApplausePostRequest> {
  if (!isSupportedContentEncoding(request.headers.get('content-encoding'))) {
    return failure(415, 'UNSUPPORTED_MEDIA_TYPE');
  }
  if (!isSupportedContentType(request.headers.get('content-type'))) {
    return failure(415, 'UNSUPPORTED_MEDIA_TYPE');
  }
  if (contentLengthExceedsLimit(request.headers.get('content-length'))) {
    return failure(413, 'PAYLOAD_TOO_LARGE');
  }

  let body: Uint8Array | 'too-large' | null;
  try {
    body = await readBoundedBody(request);
  } catch {
    return failure(400, 'INVALID_REQUEST');
  }
  if (body === 'too-large') return failure(413, 'PAYLOAD_TOO_LARGE');
  if (!body) return failure(400, 'INVALID_REQUEST');

  let parsed: unknown;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(body);
    parsed = JSON.parse(text) as unknown;
  } catch {
    return failure(400, 'INVALID_REQUEST');
  }

  if (!isPlainObject(parsed) || !hasExactKeys(parsed, ['schemaVersion', 'increments'])) {
    return failure(400, 'INVALID_REQUEST');
  }
  if (parsed.schemaVersion !== APPLAUSE_SCHEMA_VERSION || !Array.isArray(parsed.increments)) {
    return failure(400, 'INVALID_REQUEST');
  }
  if (parsed.increments.length === 0) return failure(400, 'INVALID_REQUEST');
  if (parsed.increments.length > MAX_CHARACTERS_PER_BATCH) return failure(413, 'PAYLOAD_TOO_LARGE');

  const ids = new Set<number>();
  let totalDelta = 0;
  const increments = [] as ApplausePostRequest['increments'];
  for (const item of parsed.increments) {
    if (!isPlainObject(item) || !hasExactKeys(item, ['characterId', 'delta'])) {
      return failure(400, 'INVALID_REQUEST');
    }
    const { characterId, delta } = item;
    if (
      !Number.isSafeInteger(characterId)
      || !Number.isSafeInteger(delta)
      || (delta as number) < 1
      || (delta as number) > MAX_DELTA_PER_CHARACTER
      || ids.has(characterId as number)
      || !getActiveApplauseCharacterById(characterId as number)
    ) {
      return failure(400, 'INVALID_REQUEST');
    }
    ids.add(characterId as number);
    totalDelta += delta as number;
    if (totalDelta > APPLAUSE_MAX_BATCH_DELTA) return failure(413, 'PAYLOAD_TOO_LARGE');
    increments.push({ characterId: characterId as number, delta: delta as number });
  }

  return {
    ok: true,
    value: { schemaVersion: APPLAUSE_SCHEMA_VERSION, increments },
    totalDelta,
  };
}
