export const CLOUDFLARE_IMAGE_QUALITY = 75 as const;
export const CLOUDFLARE_IMAGE_SOURCE_PREFIX = '/_daoyuan/image/';
export const CLOUDFLARE_IMAGE_ROUTE = '/_next/image';

export const CLOUDFLARE_IMAGE_DEVICE_WIDTHS = Object.freeze([
  640,
  750,
  828,
  1080,
  1200,
  1920,
  2048,
  3840,
] as const);

export const CLOUDFLARE_IMAGE_WIDTHS = Object.freeze([
  32,
  48,
  64,
  96,
  128,
  256,
  384,
  ...CLOUDFLARE_IMAGE_DEVICE_WIDTHS,
] as const);

export function normalizeCloudflareImageWidth(requestedWidth: number): number | null {
  if (
    !Number.isSafeInteger(requestedWidth)
    || requestedWidth <= 0
    || requestedWidth > CLOUDFLARE_IMAGE_WIDTHS.at(-1)!
  ) {
    return null;
  }

  return CLOUDFLARE_IMAGE_WIDTHS.find((width) => width >= requestedWidth)
    ?? CLOUDFLARE_IMAGE_WIDTHS.at(-1)!;
}

export function buildCloudflareImageUrl(
  source: string,
  requestedWidth: number,
): string | null {
  const width = normalizeCloudflareImageWidth(requestedWidth);
  if (width === null) return null;
  const parameters = new URLSearchParams({
    url: source,
    w: String(width),
    q: String(CLOUDFLARE_IMAGE_QUALITY),
  });
  return `${CLOUDFLARE_IMAGE_ROUTE}?${parameters.toString()}`;
}
