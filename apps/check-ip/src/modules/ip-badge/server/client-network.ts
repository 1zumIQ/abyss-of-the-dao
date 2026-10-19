import 'server-only';

import { geolocation, ipAddress } from '@vercel/functions';
import ipaddr from 'ipaddr.js';
import { DEFAULT_LOCALE, defineMessages, translate, type Locale } from '@daoyuan/i18n/core';

export type ClientNetwork = Readonly<{
  countryCode?: string;
  countryName?: string;
  ip: string;
}>;

const countryNames = {
  en: new Intl.DisplayNames(['en'], { fallback: 'none', type: 'region' }),
  zh: new Intl.DisplayNames(['zh-CN'], { fallback: 'none', type: 'region' }),
};
const locationMessages = defineMessages({
  en: { unknown: 'Unknown region' },
  zh: { unknown: '未知地区' },
});

function normalizeIp(value: string | null | undefined): string | undefined {
  const candidate = value?.trim();
  if (!candidate || !ipaddr.isValid(candidate)) return undefined;

  const address = ipaddr.parse(candidate);
  if (address instanceof ipaddr.IPv6 && address.isIPv4MappedAddress()) {
    return address.toIPv4Address().toString();
  }
  return address.toString();
}

function normalizeCountryCode(value: string | null | undefined): string | undefined {
  const candidate = value?.trim().toUpperCase();
  if (!candidate || candidate === 'XX' || !/^[A-Z]{2}$/u.test(candidate)) {
    return undefined;
  }
  return candidate;
}

function countryNameFor(code: string | undefined, locale: Locale): string | undefined {
  if (!code) return undefined;

  try {
    return countryNames[locale].of(code);
  } catch {
    return undefined;
  }
}

function cloudflareClientIp(headers: Headers): string | undefined {
  if (!headers.has('cf-ray')) return undefined;

  return normalizeIp(headers.get('cf-connecting-ipv6'))
    ?? normalizeIp(headers.get('cf-connecting-ip'));
}

export function resolveClientNetwork(request: Request, locale: Locale = DEFAULT_LOCALE): ClientNetwork | undefined {
  const cloudflareIp = cloudflareClientIp(request.headers);
  const ip = cloudflareIp ?? normalizeIp(ipAddress(request));
  if (!ip) return undefined;

  const countryCode = normalizeCountryCode(
    cloudflareIp
      ? request.headers.get('cf-ipcountry')
      : geolocation(request).country,
  );

  return {
    ip,
    ...(countryCode
      ? {
          countryCode,
          countryName: countryNameFor(countryCode, locale),
        }
      : {}),
  };
}

export function formatClientLocation(network: ClientNetwork, locale: Locale = DEFAULT_LOCALE): string {
  if (!network.countryCode) return translate(locationMessages, locale, 'unknown');
  return network.countryName
    ? `${network.countryCode} ${network.countryName}`
    : network.countryCode;
}
