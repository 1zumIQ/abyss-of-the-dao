import type { ProxyOptions } from 'vite';

/** Production routes these paths to the notification Worker; loopback development proxies them. */
export function notificationDevelopmentProxy(
  environment: Readonly<Record<string, string | undefined>>,
): Record<string, ProxyOptions> {
  const value = environment.NOTIFICATIONS_ZONE_ORIGIN?.trim();
  if (!value) return {};
  let origin: URL;
  try {
    origin = new URL(value);
  } catch {
    return {};
  }
  if (
    origin.protocol !== 'http:'
    || !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
    || origin.pathname !== '/'
    || origin.search || origin.hash || origin.username || origin.password
  ) return {};

  return {
    '^/api/notifications(?:/|\\?|$)': {
      target: origin.origin,
      // Keep the public Origin and Cookie headers the Worker authenticates.
      changeOrigin: false,
      ws: true,
    },
  };
}
