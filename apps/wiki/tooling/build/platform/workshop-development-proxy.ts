import { ZONE_PATHS } from '@daoyuan/content/zones';
import type { ProxyOptions } from 'vite';

const { basePath, assetPrefix } = ZONE_PATHS.workshop;

export function workshopDevelopmentProxy(
  environment: Readonly<Record<string, string | undefined>>,
): Record<string, ProxyOptions> {
  if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') return {};
  const value = environment.WORKSHOP_ZONE_ORIGIN?.trim();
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
    [`^(?:${basePath}|${assetPrefix})(?:/|\\.rsc(?:\\?|$)|\\?|$)`]: {
      target: origin.origin,
      // Keep the public Host, Origin, Cookies and RSC headers intact. Vite's
      // native proxy also carries Workshop HMR upgrades before Wiki routing.
      changeOrigin: false,
      ws: true,
    },
  };
}
