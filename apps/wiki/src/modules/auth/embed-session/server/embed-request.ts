import 'server-only';

import { readJsonRequestBody } from '@daoyuan/http/request-body';
import { decodeEmbedBootstrapRequest } from '@daoyuan/auth/contracts';

const MAX_EMBED_BOOTSTRAP_BODY_BYTES = 1024;

/** Returns the one-time grant, or null for any unacceptable request. */
export async function parseEmbedBootstrapRequest(request: Request): Promise<string | null> {
  const value = await readJsonRequestBody(request, MAX_EMBED_BOOTSTRAP_BODY_BYTES);
  return decodeEmbedBootstrapRequest(value)?.grant ?? null;
}
