import 'server-only';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { APPLAUSE_MAX_BATCH_CHARACTERS, APPLAUSE_MAX_BATCH_DELTA } from '@daoyuan/applause/domain';
import {
  APPLAUSE_SCHEMA_VERSION,
  applausePostRequestCodec,
  type ApplauseErrorCode,
  type ApplausePostRequest,
} from '@daoyuan/applause/protocol';
import { getActiveApplauseCharacterById } from '@daoyuan/content/character/registry';
import { contentLengthExceedsLimit, hasIdentityContentEncoding, parseUtf8Json, readBoundedRequestBody } from '@daoyuan/http/request-body';

const MAX_BODY_BYTES = 4096;

type RequestFailure = {
  ok: false;
  status: 400 | 413 | 415;
  code: Extract<ApplauseErrorCode, 'INVALID_REQUEST' | 'PAYLOAD_TOO_LARGE' | 'UNSUPPORTED_MEDIA_TYPE'>;
};

export type ParsedApplausePostRequest =
  | { ok: true; value: ApplausePostRequest; totalDelta: number }
  | RequestFailure;

export type ParsedApplauseQuotaRequest =
  | { ok: true; characterId?: number }
  | { ok: false };

function failure(
  status: RequestFailure['status'],
  code: RequestFailure['code'],
): RequestFailure {
  return { ok: false, status, code };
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

export const parseApplausePostRequest = Effect.fn('applause.parse_post_request')(function* (
  request: Request,
): Effect.fn.Return<ParsedApplausePostRequest> {
  if (!hasIdentityContentEncoding(request.headers.get('content-encoding'))) {
    return failure(415, 'UNSUPPORTED_MEDIA_TYPE');
  }
  if (!isSupportedContentType(request.headers.get('content-type'))) {
    return failure(415, 'UNSUPPORTED_MEDIA_TYPE');
  }
  if (contentLengthExceedsLimit(request.headers.get('content-length'), MAX_BODY_BYTES)) {
    return failure(413, 'PAYLOAD_TOO_LARGE');
  }

  const body = yield* portStep(() => readBoundedRequestBody(request, MAX_BODY_BYTES)).pipe(
    // An unreadable body is a malformed request.
    Effect.orElseSucceed(() => null),
  );
  if (body === 'too-large') return failure(413, 'PAYLOAD_TOO_LARGE');
  if (!body) return failure(400, 'INVALID_REQUEST');

  const parsed = yield* Effect.try(() => parseUtf8Json(body)).pipe(
    Effect.map((value): Readonly<{ value: unknown }> => ({ value })),
    // Bytes that are not UTF-8 JSON are a malformed request.
    Effect.orElseSucceed(() => null),
  );
  if (!parsed) return failure(400, 'INVALID_REQUEST');

  const decoded = applausePostRequestCodec.safeDecode(parsed.value);
  if (!decoded.success) return failure(400, 'INVALID_REQUEST');
  const { increments } = decoded.data.data;
  if (increments.length === 0) return failure(400, 'INVALID_REQUEST');
  if (increments.length > APPLAUSE_MAX_BATCH_CHARACTERS) {
    return failure(413, 'PAYLOAD_TOO_LARGE');
  }

  // The codec decoded positive safe integers. An increment larger than a whole
  // batch is malformed; a batch whose increments add up past the cap is too large.
  const ids = new Set<number>();
  let totalDelta = 0;
  for (const { characterId, delta } of increments) {
    if (
      delta > APPLAUSE_MAX_BATCH_DELTA
      || ids.has(characterId)
      || !getActiveApplauseCharacterById(characterId)
    ) {
      return failure(400, 'INVALID_REQUEST');
    }
    ids.add(characterId);
    totalDelta += delta;
    if (totalDelta > APPLAUSE_MAX_BATCH_DELTA) return failure(413, 'PAYLOAD_TOO_LARGE');
  }

  return {
    ok: true,
    value: { schemaVersion: APPLAUSE_SCHEMA_VERSION, increments },
    totalDelta,
  };
});

export function parseApplauseQuotaRequest(request: Request): ParsedApplauseQuotaRequest {
  const entries = Array.from(new URL(request.url).searchParams.entries());
  if (entries.length === 0) return { ok: true };
  if (entries.length !== 1 || entries[0][0] !== 'characterId') return { ok: false };
  const rawCharacterId = entries[0][1];
  if (!/^[1-9]\d*$/u.test(rawCharacterId)) return { ok: false };
  const characterId = Number(rawCharacterId);
  if (
    !Number.isSafeInteger(characterId)
    || String(characterId) !== rawCharacterId
    || !getActiveApplauseCharacterById(characterId)
  ) return { ok: false };
  return { ok: true, characterId };
}
