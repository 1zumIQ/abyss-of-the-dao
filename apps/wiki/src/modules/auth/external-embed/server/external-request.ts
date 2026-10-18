import 'server-only';

import {
  externalAuthAttemptCreateRequestCodec,
  externalAuthAttemptResultRequestCodec,
  type ExternalAuthAttemptCreateRequest,
  type ExternalAuthAttemptResultRequest,
} from '@daoyuan/auth/contracts';
import {
  contentLengthExceedsLimit,
  hasIdentityContentEncoding,
  parseUtf8Json,
  readBoundedRequestBody,
} from '@/platform/http';

const MAX_EXTERNAL_AUTH_BODY_BYTES = 4_096;

function supportedJsonContentType(value: string | null): boolean {
  if (!value) return false;
  return /^application\/json(?:\s*;\s*charset=(?:utf-8|"utf-8"))?$/iu.test(value);
}

async function readExternalAuthBody(request: Request): Promise<Uint8Array | null> {
  if (contentLengthExceedsLimit(
    request.headers.get('content-length'),
    MAX_EXTERNAL_AUTH_BODY_BYTES,
  )) return null;
  if (!hasIdentityContentEncoding(request.headers.get('content-encoding'))) return null;
  if (!supportedJsonContentType(request.headers.get('content-type'))) return null;

  let body: Awaited<ReturnType<typeof readBoundedRequestBody>>;
  try {
    body = await readBoundedRequestBody(request, MAX_EXTERNAL_AUTH_BODY_BYTES);
  } catch {
    return null;
  }
  if (!body || body === 'too-large') return null;

  return body;
}

export async function parseExternalAuthAttemptCreateRequest(
  request: Request,
): Promise<ExternalAuthAttemptCreateRequest | null> {
  const body = await readExternalAuthBody(request);
  if (!body) return null;
  let value: unknown;
  try {
    value = parseUtf8Json(body);
  } catch {
    return null;
  }
  const decoded = externalAuthAttemptCreateRequestCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

export async function parseExternalAuthAttemptResultRequest(
  request: Request,
): Promise<ExternalAuthAttemptResultRequest | null> {
  const body = await readExternalAuthBody(request);
  if (!body) return null;
  let value: unknown;
  try {
    value = parseUtf8Json(body);
  } catch {
    return null;
  }
  const decoded = externalAuthAttemptResultRequestCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}
