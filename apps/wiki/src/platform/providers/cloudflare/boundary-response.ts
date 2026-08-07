import 'server-only';

const NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'Cloudflare-CDN-Cache-Control': 'no-store',
});

export function notFoundResponse(): Response {
  return new Response(null, { status: 404, headers: NO_STORE_HEADERS });
}
