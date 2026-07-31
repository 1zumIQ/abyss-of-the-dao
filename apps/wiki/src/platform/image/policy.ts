export const WIKI_IMAGE_QUALITY = 75 as const;

export const WIKI_IMAGE_DEVICE_WIDTHS = Object.freeze([
  640,
  750,
  828,
  1080,
  1200,
  1920,
  2048,
  3840,
] as const);

export const WIKI_IMAGE_WIDTHS = Object.freeze([
  32,
  48,
  64,
  96,
  128,
  256,
  384,
  ...WIKI_IMAGE_DEVICE_WIDTHS,
] as const);

export const WIKI_CATALOG_IMAGE_PATH_PREFIX = '/characters/images/v1/';
export const WIKI_CLOUDFLARE_IMAGE_SOURCE_PREFIX = '/_daoyuan/image/';
export const WIKI_CLOUDFLARE_IMAGE_ROUTE = '/_next/image';

const IMMUTABLE_CATALOG_IMAGE_FILENAME_PATTERN = /^.+\.image\.[a-f0-9]{10}\.webp$/u;

function decodeCatalogImageFilename(filename: string): string | null {
  if (!filename || filename.includes('/') || filename.includes('\\')) return null;
  try {
    const decodedFilename = decodeURIComponent(filename);
    if (
      decodedFilename === '.'
      || decodedFilename === '..'
      || decodedFilename.includes('/')
      || decodedFilename.includes('\\')
      || encodeURIComponent(decodedFilename) !== filename
      || !IMMUTABLE_CATALOG_IMAGE_FILENAME_PATTERN.test(decodedFilename)
    ) {
      return null;
    }
    return decodedFilename;
  } catch {
    return null;
  }
}

export function responsiveWikiImageWidths(sizes: string | undefined): readonly number[] {
  if (!sizes) return WIKI_IMAGE_WIDTHS;

  const viewportPercentages = [...sizes.matchAll(/(^|\s)(1?\d?\d)vw/gu)]
    .map((match) => Number.parseInt(match[2]!, 10))
    .filter(Number.isFinite);
  if (viewportPercentages.length === 0) return WIKI_IMAGE_WIDTHS;

  const smallestRatio = Math.min(...viewportPercentages) / 100;
  const minimumWidth = WIKI_IMAGE_DEVICE_WIDTHS[0] * smallestRatio;
  return WIKI_IMAGE_WIDTHS.filter((width) => width >= minimumWidth);
}

export function resolveCloudflareWikiImageSource(src: string): string | null {
  let source: URL;
  try {
    source = new URL(src);
  } catch {
    return null;
  }
  const filename = source.pathname.slice(WIKI_CATALOG_IMAGE_PATH_PREFIX.length);
  if (
    source.username
    || source.password
    || source.search
    || source.hash
    || !source.pathname.startsWith(WIKI_CATALOG_IMAGE_PATH_PREFIX)
    || decodeCatalogImageFilename(filename) === null
  ) {
    return null;
  }

  return `${WIKI_CLOUDFLARE_IMAGE_SOURCE_PREFIX}${source.pathname.slice(1)}`;
}

export function catalogImagePathFromCloudflareSource(source: string): string | null {
  const expectedPrefix = `${
    WIKI_CLOUDFLARE_IMAGE_SOURCE_PREFIX
  }${WIKI_CATALOG_IMAGE_PATH_PREFIX.slice(1)}`;
  if (!source.startsWith(expectedPrefix) || source.includes('?') || source.includes('#')) {
    return null;
  }

  const assetPath = `/${source.slice(WIKI_CLOUDFLARE_IMAGE_SOURCE_PREFIX.length)}`;
  const filename = assetPath.slice(WIKI_CATALOG_IMAGE_PATH_PREFIX.length);
  if (decodeCatalogImageFilename(filename) === null) return null;

  return assetPath;
}

export function normalizeWikiImageWidth(requestedWidth: number): number | null {
  if (
    !Number.isSafeInteger(requestedWidth)
    || requestedWidth <= 0
    || requestedWidth > WIKI_IMAGE_WIDTHS.at(-1)!
  ) {
    return null;
  }

  return WIKI_IMAGE_WIDTHS.find((width) => width >= requestedWidth)
    ?? WIKI_IMAGE_WIDTHS.at(-1)!;
}

export function buildCloudflareWikiImageUrl(
  source: string,
  requestedWidth: number,
): string | null {
  if (catalogImagePathFromCloudflareSource(source) === null) return null;

  const width = normalizeWikiImageWidth(requestedWidth);
  if (width === null) return null;

  const parameters = new URLSearchParams({
    url: source,
    w: String(width),
    q: String(WIKI_IMAGE_QUALITY),
  });
  return `${WIKI_CLOUDFLARE_IMAGE_ROUTE}?${parameters.toString()}`;
}
