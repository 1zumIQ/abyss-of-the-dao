import 'server-only';

import {
  decodeExternalAuthAttemptCreateRequest,
  decodeExternalAuthAttemptResultRequest,
  type ExternalAuthAttemptCreateRequest,
  type ExternalAuthAttemptResultRequest,
} from '@daoyuan/auth/contracts';
import { readJsonRequestBody } from '@daoyuan/http/request-body';

const MAX_EXTERNAL_AUTH_BODY_BYTES = 4_096;

export async function parseExternalAuthAttemptCreateRequest(
  request: Request,
): Promise<ExternalAuthAttemptCreateRequest | null> {
  return decodeExternalAuthAttemptCreateRequest(
    await readJsonRequestBody(request, MAX_EXTERNAL_AUTH_BODY_BYTES),
  );
}

export async function parseExternalAuthAttemptResultRequest(
  request: Request,
): Promise<ExternalAuthAttemptResultRequest | null> {
  return decodeExternalAuthAttemptResultRequest(
    await readJsonRequestBody(request, MAX_EXTERNAL_AUTH_BODY_BYTES),
  );
}
