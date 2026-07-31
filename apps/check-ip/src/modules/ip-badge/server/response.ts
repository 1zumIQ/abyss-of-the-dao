import 'server-only';

import { makeBadge } from 'badge-maker';

import {
  formatClientLocation,
  resolveClientNetwork,
} from './client-network';

const BADGE_BLUE = '#2563eb';
const BADGE_FAILURE = '#dc2626';

const RESPONSE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'CDN-Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  'Content-Type': 'image/svg+xml; charset=utf-8',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Referrer-Policy': 'no-referrer',
  'Vercel-CDN-Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Daoyuan-Zone': 'check-ip',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
} as const;

export function createIpBadgeResponse(request: Request): Response {
  const network = resolveClientNetwork(request);
  const svg = makeBadge({
    color: network ? BADGE_BLUE : BADGE_FAILURE,
    label: network?.ip ?? '出口 IP',
    labelColor: '#555',
    message: network ? formatClientLocation(network) : '检测失败',
    style: 'flat',
  });

  return new Response(svg, {
    headers: RESPONSE_HEADERS,
  });
}
