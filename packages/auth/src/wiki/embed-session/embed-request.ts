import 'server-only';

import { jsonRequestBody, type RequestBodyReadFailed } from '@daoyuan/http/request-body';
import { decodeEmbedBootstrapRequest } from '@daoyuan/auth/contracts';
import * as Effect from 'effect/Effect';

const MAX_EMBED_BOOTSTRAP_BODY_BYTES = 1024;

/** Returns the one-time grant, or null for any unacceptable request. */
export const parseEmbedBootstrapRequest = Effect.fn('auth.parse-embed-bootstrap-request')(function* (request: Request): Effect.fn.Return<string | null, RequestBodyReadFailed> {
  const value = yield* jsonRequestBody(request, MAX_EMBED_BOOTSTRAP_BODY_BYTES);
  return decodeEmbedBootstrapRequest(value)?.grant ?? null;
});
