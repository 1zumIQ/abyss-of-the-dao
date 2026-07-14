import 'server-only';

import {
  contentLengthExceedsLimit,
  hasIdentityContentEncoding,
  parseUtf8Json,
  readBoundedRequestBody,
} from '../request-body';

const MAX_EMBED_BOOTSTRAP_BODY_BYTES = 1024;

export type EmbedBootstrapRequest =
  | { ok: true; grant: string }
  | { ok: false };

function supportedJsonContentType(value: string | null): boolean {
  if (!value) return false;
  return /^application\/json(?:\s*;\s*charset=(?:utf-8|"utf-8"))?$/iu.test(value);
}

export async function parseEmbedBootstrapRequest(request: Request): Promise<EmbedBootstrapRequest> {
  const contentLength = request.headers.get('content-length');
  if (contentLengthExceedsLimit(contentLength, MAX_EMBED_BOOTSTRAP_BODY_BYTES)) {
    return { ok: false };
  }
  if (!hasIdentityContentEncoding(request.headers.get('content-encoding'))) {
    return { ok: false };
  }
  let body: Awaited<ReturnType<typeof readBoundedRequestBody>>;
  try {
    body = await readBoundedRequestBody(request, MAX_EMBED_BOOTSTRAP_BODY_BYTES);
  } catch {
    return { ok: false };
  }
  if (body === 'too-large') return { ok: false };
  if (!body) return { ok: false };
  if (!supportedJsonContentType(request.headers.get('content-type'))) return { ok: false };
  let value: unknown;
  try {
    value = parseUtf8Json(body);
  } catch {
    return { ok: false };
  }
  if (
    typeof value !== 'object'
    || value === null
    || Array.isArray(value)
    || Object.keys(value).length !== 1
    || !Object.hasOwn(value, 'grant')
    || typeof (value as { grant?: unknown }).grant !== 'string'
  ) return { ok: false };
  return { ok: true, grant: (value as { grant: string }).grant };
}
