import {
  buildCloudflareImageUrl,
  CLOUDFLARE_IMAGE_SOURCE_PREFIX,
} from '@daoyuan/ui/image/cloudflare';

export {
  CLOUDFLARE_IMAGE_DEVICE_WIDTHS as WIKI_IMAGE_DEVICE_WIDTHS,
  CLOUDFLARE_IMAGE_WIDTHS as WIKI_IMAGE_WIDTHS,
  CLOUDFLARE_IMAGE_QUALITY as WIKI_IMAGE_QUALITY,
  CLOUDFLARE_IMAGE_ROUTE as WIKI_CLOUDFLARE_IMAGE_ROUTE,
  CLOUDFLARE_IMAGE_SOURCE_PREFIX as WIKI_CLOUDFLARE_IMAGE_SOURCE_PREFIX,
  normalizeCloudflareImageWidth as normalizeWikiImageWidth,
} from '@daoyuan/ui/image/cloudflare';

const WIKI_CATALOG_IMAGE_PATH_PREFIX = '/characters/images/v1/';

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

/**
 * A published Workshop image: its immutable pathname, keyed by its release or,
 * for newer releases, shared by its package. The image endpoint validates the
 * complete identity before any I/O; this only decides whether a URL is worth
 * sending there. OG derivatives are JPEGs for crawlers and are served from the
 * Workshop origin as they are.
 */
const WORKSHOP_RELEASE_IMAGE_PATH_PATTERN = /^\/packages\/[0-9a-f-]{36}\/(?:releases\/[0-9]+\.[0-9]+\.[0-9]+\/)?assets\/[0-9a-f]{64}\.webp$/u;

export function resolveCloudflareWikiImageSource(src: string): string | null {
  let source: URL;
  try {
    source = new URL(src);
  } catch {
    return null;
  }
  if (source.username || source.password || source.search || source.hash) return null;
  if (source.protocol === 'https:' && WORKSHOP_RELEASE_IMAGE_PATH_PATTERN.test(source.pathname)) {
    return `${CLOUDFLARE_IMAGE_SOURCE_PREFIX}${source.pathname.slice(1)}`;
  }
  const filename = source.pathname.slice(WIKI_CATALOG_IMAGE_PATH_PREFIX.length);
  if (
    !source.pathname.startsWith(WIKI_CATALOG_IMAGE_PATH_PREFIX)
    || decodeCatalogImageFilename(filename) === null
  ) {
    return null;
  }

  return `${CLOUDFLARE_IMAGE_SOURCE_PREFIX}${source.pathname.slice(1)}`;
}

function isWorkshopImageSource(source: string): boolean {
  return source.startsWith(CLOUDFLARE_IMAGE_SOURCE_PREFIX)
    && WORKSHOP_RELEASE_IMAGE_PATH_PATTERN.test(`/${source.slice(CLOUDFLARE_IMAGE_SOURCE_PREFIX.length)}`);
}

export function catalogImagePathFromCloudflareSource(source: string): string | null {
  const expectedPrefix = `${
    CLOUDFLARE_IMAGE_SOURCE_PREFIX
  }${WIKI_CATALOG_IMAGE_PATH_PREFIX.slice(1)}`;
  if (!source.startsWith(expectedPrefix) || source.includes('?') || source.includes('#')) {
    return null;
  }

  const assetPath = `/${source.slice(CLOUDFLARE_IMAGE_SOURCE_PREFIX.length)}`;
  const filename = assetPath.slice(WIKI_CATALOG_IMAGE_PATH_PREFIX.length);
  if (decodeCatalogImageFilename(filename) === null) return null;

  return assetPath;
}

export function buildCloudflareWikiImageUrl(source: string, requestedWidth: number): string | null {
  if (catalogImagePathFromCloudflareSource(source) === null && !isWorkshopImageSource(source)) return null;
  return buildCloudflareImageUrl(source, requestedWidth);
}
