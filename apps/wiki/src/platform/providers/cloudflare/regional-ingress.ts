import 'server-only';

import { renderEmbedRegionUnavailableHtml } from '@daoyuan/embed/protocol/regional-denial';

export function checkWikiRegionalIngress(request: Request): Response | null {
  const country = (request as Request & { cf?: { country?: unknown } }).cf?.country;
  if (typeof country !== 'string' || country.toUpperCase() !== 'CN') return null;
  let path: string;
  try {
    path = new URL(request.url).pathname.split('/').map(decodeURIComponent).join('/')
      .replace(/\/{2,}/gu, '/').replace(/\/$/u, '').replace(/^\/(en|zh)(?=\/)/u, '') || '/';
  } catch {
    return null;
  }
  if (path !== '/applause-character-registry.json' && path !== '/embed/applause') return null;
  const headers = {
    'Cache-Control': 'no-store',
    'Cloudflare-CDN-Cache-Control': 'no-store',
    'X-Daoyuan-Region-Availability': 'restricted',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'CF-IPCountry',
  };
  if (path === '/applause-character-registry.json') {
    return new Response(request.method === 'HEAD' ? null : '{"error":"region_unavailable"}', {
      status: 403, headers: {
        ...headers, 'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'X-Daoyuan-Region-Availability',
      },
    });
  }
  const { html, scriptSrcHash } = renderEmbedRegionUnavailableHtml({ route: 'applause', includeHashChannel: true });
  return new Response(request.method === 'HEAD' ? null : html, {
    status: 403, headers: {
      ...headers, 'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': `default-src 'none'; script-src '${scriptSrcHash}'; frame-ancestors * tauri://localhost`,
    },
  });
}
