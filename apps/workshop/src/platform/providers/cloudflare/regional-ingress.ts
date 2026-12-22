import 'server-only';

import { WORKSHOP_OPENING_PRESETS_EMBED_PATH } from '@daoyuan/content/workshop-identity';
import { embedRegionUnavailableResponse, isEmbedRegionRestricted } from '@daoyuan/embed/protocol/regional-denial';
import { publicPathname } from '@daoyuan/i18n/routing';

export function checkWorkshopRegionalIngress(request: Request): Response | null {
  if (!isEmbedRegionRestricted(request)) return null;
  const url = new URL(request.url);
  let path: string;
  try {
    path = publicPathname(decodeURIComponent(url.pathname).replace(/\/{2,}/gu, '/'), '/workshop').replace(/\/$/u, '');
  } catch {
    return null;
  }
  if (path !== WORKSHOP_OPENING_PRESETS_EMBED_PATH && path !== '/workshop/configurations') return null;
  if (path === '/workshop/configurations' && url.searchParams.get('tavernSurface') !== '1') {
    return new Response(null, { status: 302, headers: {
      'Cache-Control': 'no-store',
      'Cloudflare-CDN-Cache-Control': 'no-store',
      Vary: 'CF-IPCountry',
      Location: 'https://status.daoyuan.mayuworld.com',
    } });
  }
  return embedRegionUnavailableResponse(request, path === '/workshop/configurations' ? 'workshop-configurations' : 'opening-presets');
}
