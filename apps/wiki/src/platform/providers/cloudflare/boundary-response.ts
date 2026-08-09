import 'server-only';

import { wikiResponseHeaders } from '../response-headers';

const NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'Cloudflare-CDN-Cache-Control': 'no-store',
});

export function notFoundResponse(): Response {
  return new Response(null, {
    status: 404,
    headers: wikiResponseHeaders(NO_STORE_HEADERS),
  });
}
