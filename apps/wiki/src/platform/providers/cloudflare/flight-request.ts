import 'server-only';

export const VINEXT_FLIGHT_VARIANT_HEADERS = Object.freeze([
  'Next-Router-State-Tree',
  'Next-Router-Prefetch',
  'Next-Router-Segment-Prefetch',
  'Next-Url',
  'X-Vinext-Interception-Context',
  'X-Vinext-Mounted-Slots',
  'X-Vinext-Rsc-Render-Mode',
  'X-Vinext-Client-Reuse-Manifest',
] as const);

export function hasVinextFlightVariant(headers: Headers): boolean {
  return VINEXT_FLIGHT_VARIANT_HEADERS.some((name) => headers.has(name));
}

export function hasCanonicalRscCacheKey(url: URL): boolean {
  const entries = Array.from(url.searchParams.entries());
  return entries.length === 1
    && entries[0]?.[0] === '_rsc'
    && entries[0]?.[1] === '';
}

export function acceptsMarkdown(headers: Headers): boolean {
  return (headers.get('Accept') ?? '').split(',').some((range) => (
    range.trim().split(';', 1)[0]?.trim().toLowerCase() === 'text/markdown'
  ));
}
