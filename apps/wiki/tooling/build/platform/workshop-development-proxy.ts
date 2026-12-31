import { ZONE_PATHS } from '@daoyuan/content/zones';
import type { ProxyOptions } from 'vite';

import { readLoopbackZoneOrigin } from '../../../src/platform/zones/loopback-origin';

const { basePath, assetPrefix } = ZONE_PATHS.workshop;

export function workshopDevelopmentProxy(
  environment: Readonly<Record<string, string | undefined>>,
): Record<string, ProxyOptions> {
  if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') return {};
  const origin = readLoopbackZoneOrigin(environment.WORKSHOP_ZONE_ORIGIN);
  if (origin === null) return {};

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
