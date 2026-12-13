import 'server-only';

import {
  discordAuthStartRequestCodec,
  dpopAttemptIdSchema,
  isExternalAuthAttemptId,
  isExternalAuthEmbedReturnTo,
  type DiscordAuthStartRequest,
} from '@daoyuan/auth/contracts';
import { boundedRequestBody, contentLengthExceedsLimit, hasIdentityContentEncoding, parseUtf8Json } from '@daoyuan/http/request-body';
import * as Effect from 'effect/Effect';
import { normalizeAuthReturnTo } from './oauth-state';

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });
const UTF8_ENCODER = new TextEncoder();

const MAX_DISCORD_AUTH_START_BODY_BYTES = 4_096;
// Percent encoding can expand every UTF-8 byte to three ASCII bytes.
const MAX_DISCORD_AUTH_START_FORM_BYTES = MAX_DISCORD_AUTH_START_BODY_BYTES * 3 + 8;

export type DiscordOAuthAttemptStartRequest =
  | {
      surface: 'embed';
      mode: 'external';
      returnTo: string;
      attemptId: string;
    }
  | {
      mode: 'dpop';
      attemptId: string;
    };

function supportedStartContentType(value: string | null): boolean {
  if (!value) return false;
  return /^application\/(?:json|x-www-form-urlencoded)(?:\s*;\s*charset=(?:utf-8|"utf-8"))?$/iu.test(value);
}

export function isDiscordOAuthStartFormRequest(request: Request): boolean {
  return request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    === 'application/x-www-form-urlencoded';
}

function parseFormRequest(body: Uint8Array): unknown {
  const encoded = UTF8_DECODER.decode(body);
  // URLSearchParams tolerates malformed percent escapes and UTF-8. Reject
  // those before its standard form decoding can replace the invalid bytes.
  decodeURIComponent(encoded.replaceAll('+', ' '));
  const params = new URLSearchParams(encoded);
  if (params.size !== 1 || !params.has('request')) return null;
  const decoded = UTF8_ENCODER.encode(params.get('request')!);
  if (decoded.byteLength > MAX_DISCORD_AUTH_START_BODY_BYTES) return null;
  return parseUtf8Json(decoded);
}

function hasOnlySingleValues(
  params: URLSearchParams,
  allowedKeys: ReadonlySet<string>,
): boolean {
  const counts = new Map<string, number>();
  for (const key of params.keys()) {
    if (!allowedKeys.has(key)) return false;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.values()].every((count) => count === 1);
}

export const parseDiscordOAuthStartRequest = Effect.fn('auth.parse-discord-oauth-start-request')(function* (
  request: Request,
  authOrigin: string,
): Effect.fn.Return<DiscordAuthStartRequest | null> {
  const isForm = isDiscordOAuthStartFormRequest(request);
  const maxBytes = isForm ? MAX_DISCORD_AUTH_START_FORM_BYTES : MAX_DISCORD_AUTH_START_BODY_BYTES;
  if (
    contentLengthExceedsLimit(
      request.headers.get('content-length'),
      maxBytes,
    )
    || !hasIdentityContentEncoding(request.headers.get('content-encoding'))
    || !supportedStartContentType(request.headers.get('content-type'))
  ) return null;

  const body = yield* boundedRequestBody(request, maxBytes).pipe(
    // A body that cannot be read is a malformed start request.
    Effect.orElseSucceed(() => null),
  );
  if (!body || body === 'too-large') return null;

  let value: unknown;
  try {
    value = isForm ? parseFormRequest(body) : parseUtf8Json(body);
  } catch {
    return null;
  }
  const decoded = discordAuthStartRequestCodec.safeDecode(value);
  if (!decoded.success) return null;
  const parsed = decoded.data.data;
  if (isForm && parsed.mode === 'popup' && !parsed.requestId) return null;
  const returnTo = normalizeAuthReturnTo(parsed.returnTo, authOrigin);
  return returnTo ? { ...parsed, returnTo } : null;
});

export function parseDiscordOAuthAttemptStartRequest(
  params: URLSearchParams,
  authOrigin: string,
): DiscordOAuthAttemptStartRequest | null {
  const modeValue = params.get('mode');
  if (modeValue === 'dpop') {
    if (!hasOnlySingleValues(params, new Set(['mode', 'attemptId']))) return null;
    const attemptId = params.get('attemptId');
    return dpopAttemptIdSchema.safeParse(attemptId).success
      ? { mode: 'dpop', attemptId: attemptId! }
      : null;
  }
  if (modeValue !== 'external') return null;
  if (!hasOnlySingleValues(
    params,
    new Set(['mode', 'surface', 'returnTo', 'attemptId']),
  )) return null;
  const returnTo = normalizeAuthReturnTo(params.get('returnTo'), authOrigin);
  const attemptId = params.get('attemptId');
  if (
    params.get('surface') !== 'embed'
    || !returnTo
    || !isExternalAuthEmbedReturnTo(returnTo)
    || !isExternalAuthAttemptId(attemptId)
  ) return null;
  return {
    surface: 'embed',
    mode: 'external',
    returnTo,
    attemptId,
  };
}
