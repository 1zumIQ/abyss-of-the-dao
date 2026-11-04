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

  return `${CLOUDFLARE_IMAGE_SOURCE_PREFIX}${source.pathname.slice(1)}`;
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
  if (catalogImagePathFromCloudflareSource(source) === null) return null;
  return buildCloudflareImageUrl(source, requestedWidth);
}
