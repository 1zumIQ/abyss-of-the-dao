import { CATALOG_IMAGE_NAMESPACE } from '@daoyuan/content/images/limits';
import {
  WORKSHOP_PACKAGE_IMAGE_PATHNAME_PATTERN,
  WORKSHOP_RELEASE_IMAGE_PATHNAME_PATTERN,
} from '@daoyuan/content/workshop-identity/release-pathname-grammar';
import {
  buildCloudflareImageUrl,
  CLOUDFLARE_IMAGE_SOURCE_PREFIX,
} from '@daoyuan/ui/image/cloudflare';

const WIKI_CATALOG_IMAGE_PATH_PREFIX = `/${CATALOG_IMAGE_NAMESPACE}/`;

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
 * Whether a store-relative pathname is a published Workshop image, keyed by its
 * release or shared by its package. OG derivatives are JPEGs for crawlers and
 * are served from the Workshop origin as they are.
 */
function isWorkshopImagePathname(pathname: string): boolean {
  return WORKSHOP_PACKAGE_IMAGE_PATHNAME_PATTERN.test(pathname) || WORKSHOP_RELEASE_IMAGE_PATHNAME_PATTERN.test(pathname);
}

export function resolveCloudflareWikiImageSource(src: string): string | null {
  let source: URL;
  try {
    source = new URL(src);
  } catch {
    return null;
  }
  if (source.username || source.password || source.search || source.hash) return null;
  if (source.protocol === 'https:' && isWorkshopImagePathname(source.pathname.slice(1))) {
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
    && isWorkshopImagePathname(source.slice(CLOUDFLARE_IMAGE_SOURCE_PREFIX.length));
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
