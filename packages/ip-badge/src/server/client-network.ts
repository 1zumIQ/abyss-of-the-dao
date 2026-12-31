import 'server-only';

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
  if (!candidate) return undefined;

  let address: ipaddr.IPv4 | ipaddr.IPv6;
  try {
    address = ipaddr.parse(candidate);
  } catch {
    // `parse` throws exactly when `isValid` is false: the header holds no address.
    return undefined;
  }
  if (address instanceof ipaddr.IPv6) {
    return address.isIPv4MappedAddress() ? address.toIPv4Address().toString() : formatIpv6(address);
  }
  return address.toString();
}

/**
 * RFC 5952 text: lowercase hex, and `::` for the first of the longest runs of
 * two or more zero groups. ipaddr.js shortens the last of equally long runs.
 */
function formatIpv6(address: ipaddr.IPv6): string {
  const { parts } = address;
  let best = { start: -1, length: 1 };
  for (let start = 0; start < parts.length; start += 1) {
    let length = 0;
    while (parts[start + length] === 0) length += 1;
    if (length > best.length) best = { start, length };
  }
  const hex = (groups: readonly number[]) => groups.map((group) => group.toString(16)).join(':');
  const text = best.start < 0
    ? hex(parts)
    : `${hex(parts.slice(0, best.start))}::${hex(parts.slice(best.start + best.length))}`;
  return address.zoneId === undefined ? text : `${text}%${address.zoneId}`;
}

function normalizeCountryCode(value: string | null | undefined): string | undefined {
  const candidate = value?.trim().toUpperCase();
  if (!candidate || candidate === 'XX' || !/^[A-Z]{2}$/u.test(candidate)) {
    return undefined;
  }
  return candidate;
}

function countryNameFor(code: string | undefined, locale: Locale): string | undefined {
  return code === undefined ? undefined : countryNames[locale].of(code);
}

const cloudflareIpHeaders = ['cf-connecting-ipv6', 'cf-connecting-ip'] as const;
/** The client address Vercel sets, read when Cloudflare gives none. */
const platformIpHeader = 'x-real-ip';

function cloudflareClientIp(headers: Headers): string | undefined {
  if (!headers.has('cf-ray')) return undefined;
  for (const name of cloudflareIpHeaders) {
    const ip = normalizeIp(headers.get(name));
    if (ip) return ip;
  }
}

/** A consulted IP source: absent, or present without a valid address. */
type ClientIpSourceState = 'missing' | 'invalid';

export type ClientNetworkFailure = Readonly<{
  provider: 'cloudflare' | 'other';
  /** States of every consulted header; the rejected values are never copied. */
  sources: Readonly<Record<string, ClientIpSourceState>>;
}>;

function sourceState(value: string | null): ClientIpSourceState {
  return value === null || value.trim() === '' ? 'missing' : 'invalid';
}

/** Why `resolveClientNetwork` found no address, in its own lookup order. */
export function describeClientNetworkFailure(request: Request): ClientNetworkFailure {
  const cloudflare = request.headers.has('cf-ray');
  const names = cloudflare
    ? [...cloudflareIpHeaders, platformIpHeader]
    : [platformIpHeader];
  return {
    provider: cloudflare ? 'cloudflare' : 'other',
    sources: Object.fromEntries(names.map((name) => [name, sourceState(request.headers.get(name))])),
  };
}

export function resolveClientNetwork(request: Request, locale: Locale = DEFAULT_LOCALE): ClientNetwork | undefined {
  const cloudflareIp = cloudflareClientIp(request.headers);
  const ip = cloudflareIp ?? normalizeIp(request.headers.get(platformIpHeader));
  if (!ip) return undefined;

  const countryCode = normalizeCountryCode(
    request.headers.get(cloudflareIp ? 'cf-ipcountry' : 'x-vercel-ip-country'),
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
