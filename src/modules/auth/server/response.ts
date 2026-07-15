import 'server-only';

export const AUTH_NO_STORE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Cache-Control': 'private, no-store',
  'Vercel-CDN-Cache-Control': 'no-store',
});

export function authJson(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: AUTH_NO_STORE_HEADERS,
  });
}

export function authServiceUnavailable(): Response {
  return authJson({ error: 'AUTH_UNAVAILABLE' }, 503);
}
