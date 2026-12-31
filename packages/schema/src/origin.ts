/**
 * The origins a configuration value or a message may name. Each parser takes
 * exactly what `URL.origin` prints, so credentials, a path, a query, a
 * fragment, a default port and surrounding whitespace are all refused.
 */

/** Whether a `URL.hostname` is this machine. */
export function isLoopbackHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

/** One exact `http:` or `https:` origin, or null. */
export function parseHttpOrigin(value: string | undefined): URL | null {
  if (value === undefined) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === value ? url : null;
}

/** One exact `https:` origin, or null. */
export function parseHttpsOrigin(value: string | undefined): URL | null {
  const url = parseHttpOrigin(value);
  return url?.protocol === 'https:' ? url : null;
}

/** One exact `https:` origin, or an `http:` one on this machine for development, or null. */
export function parseHttpsOrLoopbackOrigin(value: string | undefined): URL | null {
  const url = parseHttpOrigin(value);
  return url !== null && (url.protocol === 'https:' || isLoopbackHostname(url.hostname)) ? url : null;
}
