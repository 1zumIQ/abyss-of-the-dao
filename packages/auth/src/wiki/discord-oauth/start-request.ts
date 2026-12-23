import 'server-only';

import {
  discordAuthStartRequestCodec,
  normalizeAuthReturnTo,
  parseAuthAttemptStart,
  type AuthAttemptStart,
  type DiscordAuthStartRequest,
} from '@daoyuan/auth/contracts';
import {
  contentLengthExceedsLimit,
  hasIdentityContentEncoding,
  hasUtf8ContentType,
  parseUtf8Json,
  requestBodyBytes,
  type RequestBodyReadFailed,
} from '@daoyuan/http/request-body';
import * as Effect from 'effect/Effect';

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });
const UTF8_ENCODER = new TextEncoder();

const START_CONTENT_TYPES = ['application/json', 'application/x-www-form-urlencoded'];
const MAX_DISCORD_AUTH_START_BODY_BYTES = 4_096;
// Percent encoding can expand every UTF-8 byte to three ASCII bytes.
const MAX_DISCORD_AUTH_START_FORM_BYTES = MAX_DISCORD_AUTH_START_BODY_BYTES * 3 + 8;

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

export const parseDiscordOAuthStartRequest = Effect.fn('auth.parse-discord-oauth-start-request')(function* (
  request: Request,
): Effect.fn.Return<DiscordAuthStartRequest | null, RequestBodyReadFailed> {
  const isForm = isDiscordOAuthStartFormRequest(request);
  const maxBytes = isForm ? MAX_DISCORD_AUTH_START_FORM_BYTES : MAX_DISCORD_AUTH_START_BODY_BYTES;
  if (
    contentLengthExceedsLimit(
      request.headers.get('content-length'),
      maxBytes,
    )
    || !hasIdentityContentEncoding(request.headers.get('content-encoding'))
    || !hasUtf8ContentType(request.headers.get('content-type'), START_CONTENT_TYPES)
  ) return null;

  const body = yield* requestBodyBytes(request, maxBytes);
  if (!body || body === 'too-large') return null;

  let value: unknown;
  try {
    value = isForm ? parseFormRequest(body) : parseUtf8Json(body);
  } catch {
    // A body that is not a UTF-8 form or JSON document is the sender's malformed request.
    return null;
  }
  const decoded = discordAuthStartRequestCodec.safeDecode(value);
  if (!decoded.success) return null;
  const parsed = decoded.data.data;
  if (isForm && parsed.mode === 'popup' && !parsed.requestId) return null;
  const returnTo = normalizeAuthReturnTo(parsed.returnTo);
  return returnTo ? { ...parsed, returnTo } : null;
});

/** Reads a bound attempt's start query, with the return path in canonical form. */
export function parseDiscordOAuthAttemptStartRequest(params: URLSearchParams): AuthAttemptStart | null {
  return parseAuthAttemptStart(params, normalizeAuthReturnTo);
}
