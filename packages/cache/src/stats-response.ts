import 'server-only';

import { createHash } from 'node:crypto';
import { matchesIfNoneMatch } from '@daoyuan/cache/if-none-match';

/** Validate the exact JSON bytes even when the route bypasses the Response Store. */
export function statsJsonResponse(request: Request, json: string, headers: Headers, head: boolean): Response {
  const etag = '"' + createHash('sha256').update(json).digest('hex') + '"';
  headers.set('ETag', etag);
  if (matchesIfNoneMatch(request.headers.get('If-None-Match'), etag)) {
    return new Response(null, { status: 304, headers });
  }
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Content-Length', String(new TextEncoder().encode(json).byteLength));
  return new Response(head ? null : json, { headers });
}
