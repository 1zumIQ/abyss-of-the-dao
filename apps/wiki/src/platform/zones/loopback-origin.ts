import { isLoopbackHostname } from '@daoyuan/schema/origin';

/**
 * The origin of another zone running on this machine, which the Wiki composes
 * behind itself only in development. A deployed Wiki configures no such
 * origin, and any other address reads as null, so it never proxies a zone.
 * Vite's configuration reads it too, outside the server condition.
 */
export function readLoopbackZoneOrigin(value: string | undefined): URL | null {
  let url: URL;
  try {
    url = new URL(value?.trim() ?? '');
  } catch {
    return null;
  }
  const bare = url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password;
  return bare && url.protocol === 'http:' && isLoopbackHostname(url.hostname) ? url : null;
}
