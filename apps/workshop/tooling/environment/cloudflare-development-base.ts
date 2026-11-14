import { ZONE_PATHS } from '@daoyuan/content/zones';
import type { Plugin } from 'vite';

const { basePath, assetPrefix } = ZONE_PATHS.workshop;

export const WORKSHOP_DEVELOPMENT_ASSET_BASE = `${assetPrefix}/`;
const PAGE_REQUEST = new RegExp(`^${basePath}(?:/|\\.rsc(?:\\?|$)|\\?|$)`, 'u');

export function workshopDevelopmentBase(): Plugin {
  return {
    name: 'workshop-development-base',
    apply: 'serve',
    enforce: 'pre',
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        if (PAGE_REQUEST.test(request.url ?? '')) {
          // Vite strips its asset base before routing. Keep Connect's original
          // URL for the Cloudflare request adapter, which restores application
          // URLs, while allowing /workshop pages through Vite's base middleware.
          request.originalUrl ??= request.url;
          request.url = `${WORKSHOP_DEVELOPMENT_ASSET_BASE}${request.url!.slice(1)}`;
        }
        next();
      });
    },
  };
}
