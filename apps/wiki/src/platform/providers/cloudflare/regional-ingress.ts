import 'server-only';

import { REGIONAL_AVAILABILITY_HEADER } from '@daoyuan/embed/protocol/regional-availability';
import { embedRegionUnavailableResponse, isEmbedRegionRestricted } from '@daoyuan/embed/protocol/regional-denial';
import { publicPathname } from '@daoyuan/i18n/routing';

import { boundaryPathname } from './boundary-path';
import { CHARACTER_REGISTRY_PATH } from './character-registry-asset';

export function checkWikiRegionalIngress(request: Request): Response | null {
  if (!isEmbedRegionRestricted(request)) return null;
  // The registry is a static asset, which Cloudflare serves by its exact path only.
  if (new URL(request.url).pathname === CHARACTER_REGISTRY_PATH) {
    return new Response(request.method === 'HEAD' ? null : '{"error":"region_unavailable"}', {
      status: 403,
      headers: {
        'Cache-Control': 'no-store',
        'Cloudflare-CDN-Cache-Control': 'no-store',
        [REGIONAL_AVAILABILITY_HEADER]: 'restricted',
        'X-Content-Type-Options': 'nosniff',
        Vary: 'CF-IPCountry',
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'X-Daoyuan-Region-Availability',
      },
    });
  }
  const requested = boundaryPathname(request);
  if (requested === null || publicPathname(requested).replace(/\/$/u, '') !== '/embed/applause') return null;
  return embedRegionUnavailableResponse(request, 'applause');
}
