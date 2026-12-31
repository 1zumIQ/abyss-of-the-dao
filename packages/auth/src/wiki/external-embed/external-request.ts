import 'server-only';

import {
  decodeExternalAuthAttemptCreateRequest,
  decodeExternalAuthAttemptResultRequest,
  type ExternalAuthAttemptCreateRequest,
  type ExternalAuthAttemptResultRequest,
} from '@daoyuan/auth/contracts';
import { jsonRequestBody, type RequestBodyReadFailed } from '@daoyuan/http/request-body';
import * as Effect from 'effect/Effect';

const MAX_EXTERNAL_AUTH_BODY_BYTES = 4_096;

export const parseExternalAuthAttemptCreateRequest = Effect.fn('auth.parse-external-auth-attempt-create-request')(function* (
  request: Request,
): Effect.fn.Return<ExternalAuthAttemptCreateRequest | null, RequestBodyReadFailed> {
  return decodeExternalAuthAttemptCreateRequest(
    yield* jsonRequestBody(request, MAX_EXTERNAL_AUTH_BODY_BYTES),
  );
});

export const parseExternalAuthAttemptResultRequest = Effect.fn('auth.parse-external-auth-attempt-result-request')(function* (
  request: Request,
): Effect.fn.Return<ExternalAuthAttemptResultRequest | null, RequestBodyReadFailed> {
  return decodeExternalAuthAttemptResultRequest(
    yield* jsonRequestBody(request, MAX_EXTERNAL_AUTH_BODY_BYTES),
  );
});
