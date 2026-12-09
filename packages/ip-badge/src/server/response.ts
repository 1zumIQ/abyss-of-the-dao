import 'server-only';

import { makeBadge } from 'badge-maker';
import { DEFAULT_LOCALE, defineMessages, parseLocale, translate } from '@daoyuan/i18n/core';

import {
  describeClientNetworkFailure,
  formatClientLocation,
  resolveClientNetwork,
} from './client-network';
import { failureIdHeaderEntries } from '@daoyuan/monitoring/failure-reference';

import { logCheckIpFailure } from './diagnostics';

const badgeMessages = defineMessages({
  en: { failure: 'Detection failed' },
  zh: { failure: '检测失败' },
});

const COLOR_SUCCESS = '#10b981';
const COLOR_WARNING = '#d97706';
const COLOR_FAILURE = '#dc2626';
const COLOR_LABEL = '#1e293b';

// Pure inline SVG vector paths for DaoYuan logo (100% browser & <img src> compatible, no <image> tag needed)
const DAOYUAN_LOGO_VECTOR = `<g transform="translate(5, 3) scale(0.5833)">
  <path fill="#c0a060" d="M10 0h3v1h-3zM12 3h1v1h-1zM7 4h1v1h-1zM12 4h1v1h-1zM14 4h1v1h-1zM5 6h1v1h-1zM9 6h1v1h-1zM4 7h1v1h-1zM8 7h3v1h-3zM19 7h1v1h-1zM3 8h1v1h-1zM8 8h1v1h-1zM3 9h1v1h-1zM11 9h1v1h-1zM13 9h1v1h-1zM20 9h1v1h-1zM12 10h1v1h-1zM14 10h2v1h-2zM14 11h1v1h-1zM13 12h2v1h-2zM18 12h1v1h-1zM13 13h1v1h-1zM15 13h1v1h-1zM12 14h1v1h-1zM14 14h1v1h-1zM4 15h1v1h-1zM7 15h1v1h-1zM10 15h1v1h-1zM12 15h1v1h-1zM16 15h1v1h-1zM19 15h2v1h-2zM10 16h1v1h-1zM17 16h1v1h-1zM13 17h1v1h-1zM5 19h1v1h-1zM13 19h1v1h-1zM18 19h1v1h-1zM6 20h1v1h-1zM9 20h2v1h-2zM14 20h2v1h-2zM17 20h1v1h-1zM8 21h3v1h-3zM13 21h2v1h-2zM16 21h1v1h-1zM7 22h1v1h-1zM9 22h5v1h-5zM11 23h1v1h-1z"/>
  <path fill="#a0a080" d="M13 0h1v1h-1zM12 20h1v1h-1zM11 21h1v1h-1z"/>
  <path fill="#c0c080" d="M9 1h1v1h-1zM10 2h1v1h-1zM11 5h1v1h-1z"/>
  <path fill="#a08060" d="M10 1h1v1h-1zM9 3h1v1h-1zM15 4h1v1h-1zM17 4h1v1h-1zM5 5h1v1h-1zM20 10h1v1h-1zM2 11h1v1h-1zM7 11h1v1h-1zM2 12h1v1h-1zM7 12h1v1h-1zM16 12h2v1h-2zM4 13h2v1h-2zM14 13h1v1h-1zM20 13h1v1h-1zM2 14h1v1h-1zM4 14h1v1h-1zM10 14h1v1h-1zM20 14h1v1h-1zM3 15h1v1h-1zM5 15h2v1h-2zM11 15h1v1h-1zM14 15h2v1h-2zM18 15h1v1h-1zM21 15h1v1h-1zM2 16h2v1h-2zM14 16h3v1h-3zM19 16h1v1h-1zM3 17h1v1h-1zM20 17h1v1h-1zM4 18h1v1h-1zM16 18h1v1h-1zM18 18h1v1h-1zM4 19h1v1h-1zM12 19h1v1h-1zM17 19h1v1h-1zM13 20h1v1h-1zM7 21h1v1h-1zM12 21h1v1h-1zM8 23h1v1h-1z"/>
  <path fill="#a0a060" d="M11 1h1v1h-1zM9 2h1v1h-1zM16 4h1v1h-1zM6 5h1v1h-1zM4 6h1v1h-1zM12 6h1v1h-1zM19 6h1v1h-1zM20 8h1v1h-1zM9 9h1v1h-1zM14 9h1v1h-1zM3 10h1v1h-1zM16 11h1v1h-1zM20 11h1v1h-1zM5 12h2v1h-2zM8 12h1v1h-1zM12 13h1v1h-1zM16 13h1v1h-1zM18 13h1v1h-1zM15 14h1v1h-1zM21 14h1v1h-1zM8 15h1v1h-1zM4 16h1v1h-1zM7 16h3v1h-3zM12 16h2v1h-2zM11 18h1v1h-1zM14 19h1v1h-1zM19 19h1v1h-1zM11 20h1v1h-1zM15 21h1v1h-1zM17 21h1v1h-1zM12 23h1v1h-1z"/>
  <path fill="#e0c060" d="M13 3h1v1h-1zM10 6h1v1h-1zM9 8h1v1h-1zM10 9h1v1h-1zM13 10h1v1h-1zM13 11h1v1h-1zM15 11h1v1h-1zM12 18h2v1h-2z"/>
  <path fill="#e0a060" d="M8 4h1v1h-1zM15 12h1v1h-1zM13 14h1v1h-1z"/>
  <path fill="#c0a080" d="M13 4h1v1h-1zM17 5h1v1h-1zM18 6h1v1h-1z"/>
  <path fill="#e0c080" d="M12 5h2v1h-2zM10 8h2v1h-2zM12 9h1v1h-1zM11 17h2v1h-2zM14 18h1v1h-1z"/>
  <path fill="#c0c060" d="M11 6h1v1h-1zM11 10h1v1h-1zM19 12h1v1h-1zM11 16h1v1h-1zM10 17h1v1h-1zM18 20h1v1h-1z"/>
  <path fill="#808060" d="M2 10h1v1h-1zM21 10h1v1h-1zM3 11h1v1h-1zM9 11h2v1h-2zM21 11h1v1h-1zM10 12h1v1h-1zM12 12h1v1h-1zM21 12h1v1h-1zM2 13h1v1h-1zM6 13h5v1h-5zM17 13h1v1h-1zM19 13h1v1h-1zM21 13h1v1h-1zM6 14h1v1h-1zM8 14h1v1h-1zM16 14h1v1h-1zM2 15h1v1h-1zM9 15h1v1h-1zM17 15h1v1h-1zM18 16h1v1h-1zM21 16h1v1h-1zM4 17h1v1h-1zM19 17h1v1h-1zM5 20h1v1h-1zM7 20h2v1h-2zM16 20h1v1h-1zM14 22h1v1h-1zM9 23h2v1h-2zM13 23h1v1h-1z"/>
  <path fill="#c08060" d="M11 14h1v1h-1zM13 15h1v1h-1zM5 16h2v1h-2zM20 16h1v1h-1zM10 19h2v1h-2zM15 19h1v1h-1zM8 22h1v1h-1z"/>
  <path fill="#c08040" d="M19 18h1v1h-1z"/>
</g>`;

const DUMMY_LOGO_PLACEHOLDER = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNCIgaGVpZ2h0PSIxNCI+PC9zdmc+';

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
  try {
    return renderIpBadgeResponse(request);
  } catch (error) {
    // The platform still records the failed request; this keeps the cause.
    logCheckIpFailure({ event: 'check_ip_request_failure', operation: 'render_badge' }, request, error);
    throw error;
  }
}

function renderIpBadgeResponse(request: Request): Response {
  const language = request.headers.get('accept-language')?.split(',')[0]?.split(';')[0];
  const locale = parseLocale(language?.trim().toLowerCase().split('-')[0]) ?? DEFAULT_LOCALE;
  const network = resolveClientNetwork(request, locale);
  const isCnIp = network?.countryCode === 'CN';

  let color: string;
  let message: string;
  let failureId: string | null = null;

  if (!network) {
    failureId = logCheckIpFailure({
      event: 'check_ip_detection_failure',
      operation: 'resolve_client_network',
      ...describeClientNetworkFailure(request),
    }, request);
    color = COLOR_FAILURE;
    message = `✕ ${translate(badgeMessages, locale, 'failure')}`;
  } else if (!network.countryCode || isCnIp) {
    color = COLOR_WARNING;
    message = `⚠ ${network.ip} ${formatClientLocation(network, locale)}`;
  } else {
    color = COLOR_SUCCESS;
    message = `✓ ${network.ip} ${formatClientLocation(network, locale)}`;
  }

  const badgeSvg = makeBadge({
    color,
    label: 'mayuworld.com',
    labelColor: COLOR_LABEL,
    logoBase64: DUMMY_LOGO_PLACEHOLDER,
    message,
    style: 'flat',
  });

  // Replace <image .../> with pure inline vector paths so no <image> element exists
  const svg = badgeSvg.replace(/<image[^>]*\/>/, DAOYUAN_LOGO_VECTOR);

  return new Response(svg, {
    // A failed detection names its Workers Logs record.
    headers: { ...RESPONSE_HEADERS, ...failureIdHeaderEntries(failureId) },
  });
}
