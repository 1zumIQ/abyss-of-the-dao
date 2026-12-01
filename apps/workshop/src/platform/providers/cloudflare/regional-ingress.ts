import 'server-only';

import { renderEmbedRegionUnavailableHtml } from '@daoyuan/embed/protocol/regional-denial';

export function checkWorkshopRegionalIngress(request: Request): Response | null {
  const country = (request as Request & { cf?: { country?: unknown } }).cf?.country;
  if (typeof country !== 'string' || country.toUpperCase() !== 'CN') return null;
  const url = new URL(request.url);
  let path: string;
  try {
    path = url.pathname.split('/').map(decodeURIComponent).join('/')
      .replace(/\/{2,}/gu, '/').replace(/\/$/u, '').replace(/^\/workshop\/(en|zh)(?=\/)/u, '/workshop') || '/';
  } catch {
    return null;
  }
  if (path !== '/workshop/embed/opening-presets' && path !== '/workshop/configurations') return null;
  const headers = {
    'Cache-Control': 'no-store', 'Cloudflare-CDN-Cache-Control': 'no-store', Vary: 'CF-IPCountry',
  };
  if (path === '/workshop/configurations' && url.searchParams.get('tavernSurface') !== '1') {
    return new Response(null, { status: 302, headers: { ...headers, Location: 'https://status.daoyuan.mayuworld.com' } });
  }
  const route = path === '/workshop/configurations' ? 'workshop-configurations' : 'opening-presets';
  const { html, scriptSrcHash } = renderEmbedRegionUnavailableHtml({ route });
  return new Response(request.method === 'HEAD' ? null : html, {
    status: 403, headers: {
      ...headers, 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
      'X-Daoyuan-Region-Availability': 'restricted',
      'Content-Security-Policy': `default-src 'none'; script-src '${scriptSrcHash}'; frame-ancestors * tauri://localhost`,
    },
  });
}
