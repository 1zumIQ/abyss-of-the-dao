import 'server-only';

import { geolocation, ipAddress } from '@vercel/functions';
import ipaddr from 'ipaddr.js';

export type ClientNetwork = Readonly<{
  countryCode?: string;
  countryName?: string;
  ip: string;
}>;

const countryNames = new Intl.DisplayNames(['zh-CN'], {
  fallback: 'none',
  type: 'region',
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

function countryNameFor(code: string | undefined): string | undefined {
  if (!code) return undefined;

  try {
    return countryNames.of(code);
  } catch {
    return undefined;
  }
}

function cloudflareClientIp(headers: Headers): string | undefined {
  if (!headers.has('cf-ray')) return undefined;

  return normalizeIp(headers.get('cf-connecting-ipv6'))
    ?? normalizeIp(headers.get('cf-connecting-ip'));
}

export function resolveClientNetwork(request: Request): ClientNetwork | undefined {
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
          countryName: countryNameFor(countryCode),
        }
      : {}),
  };
}

export function formatClientLocation(network: ClientNetwork): string {
  if (!network.countryCode) return '未知地区';
  return network.countryName
    ? `${network.countryCode} ${network.countryName}`
    : network.countryCode;
}
