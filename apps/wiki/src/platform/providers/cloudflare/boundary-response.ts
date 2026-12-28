import 'server-only';

import { wikiResponseHeaders } from '../response-headers';

const NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'Cloudflare-CDN-Cache-Control': 'no-store',
});

/** Answers whether something is shown by the status alone; only a HEAD request asks. */
export function visibilityResponse(request: Request, status: number): Response {
  return new Response(null, {
    status: request.method === 'HEAD' ? status : 405,
    headers: wikiResponseHeaders({ ...NO_STORE_HEADERS, Allow: 'HEAD' }),
  });
}

export function notFoundResponse(): Response {
  return new Response(null, {
    status: 404,
    headers: wikiResponseHeaders(NO_STORE_HEADERS),
  });
}
