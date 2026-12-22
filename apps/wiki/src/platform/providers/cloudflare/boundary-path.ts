import 'server-only';

/**
 * The path a Worker boundary checks, or null when it cannot be decoded. The
 * framework decodes each segment before it matches a route, so
 * `/api/%69nternal/...` is an internal route. An encoded slash also separates
 * segments here: a boundary may check more than the framework would match,
 * never less.
 */
export function boundaryPathname(request: Request): string | null {
  try {
    return decodeURIComponent(new URL(request.url).pathname).replace(/\/{2,}/gu, '/');
  } catch {
    return null;
  }
}
