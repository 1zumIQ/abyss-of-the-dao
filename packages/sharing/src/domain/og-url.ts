import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import {
  parseWorkshopEntrySegment,
  workshopEntryPath,
  workshopListPath,
  WORKSHOP_WIKI_PATH,
} from '@daoyuan/content/wiki-dataset/routes';
import {
  decodeCanonicalWorkshopRouteSegment,
  WORKSHOP_PACKAGE_ID_PATTERN,
  workshopExactReleasePagePath,
  workshopPackagePagePath,
} from '@daoyuan/content/workshop-identity';
import { ZONE_PATHS } from '@daoyuan/content/zones';
import type { Locale } from '@daoyuan/i18n/core';

import type { ShareLandingPayload } from './share';
import { WORKSHOP_RELEASE_VERSION_PATTERN, type WikiEntrySubject, type WorkshopPackageSubject } from './subject';

/**
 * The URLs of social images, for the pages that name one and the Worker that
 * answers it. A resource's image path is its page path below `/api/og`; a
 * builtin character and a share keep the query form they were published with.
 */
export const SHARE_OG_IMAGE_PATH = '/api/og';
/**
 * The query parameter naming the image language. A page always sets it, so
 * each language of one resource is its own URL.
 */
export const SHARE_OG_LOCALE_PARAM = 'lang';
export const SHARE_OG_IMAGE_SIZE = Object.freeze({ width: 1200, height: 630 });

/** The site card of pages about no single resource. */
export type SiteSubject = Readonly<{ kind: 'site'; site: 'wiki' | 'workshop' }>;
/** What an image path below `/api/og` names. */
export type OgPathSubject = SiteSubject | WikiEntrySubject | WorkshopPackageSubject;

const WIKI_ROOT = '/wiki';
const WORKSHOP_ROOT = ZONE_PATHS.workshop.basePath;
const WIKI_WORKSHOP_ROOT = `${WIKI_ROOT}${WORKSHOP_ROOT}`;
const WIKI_ENTRY_KINDS = ['character', 'lore'] as const satisfies readonly WikiEntryKind[];

/** A page path of the `/vws` source below the image root. */
function wikiWorkshopPath(pagePath: string): string {
  return `${WIKI_WORKSHOP_ROOT}${pagePath.slice(WORKSHOP_WIKI_PATH.length)}`;
}

export function ogImagePath(subject: OgPathSubject): string {
  switch (subject.kind) {
    case 'site':
      return `${SHARE_OG_IMAGE_PATH}${subject.site === 'wiki' ? WIKI_ROOT : WORKSHOP_ROOT}`;
    case 'wiki-entry':
      return `${SHARE_OG_IMAGE_PATH}${wikiWorkshopPath(workshopEntryPath(subject.entryKind, subject.entryId))}`;
    case 'package':
      return `${SHARE_OG_IMAGE_PATH}${workshopPackagePagePath(subject.packageId)}`;
    case 'release':
      return `${SHARE_OG_IMAGE_PATH}${workshopExactReleasePagePath(subject.packageId, subject.version)}`;
  }
}

/**
 * What an image URL's path names: a resource, `query` for the original route
 * whose query names it, or null for a path that is no image.
 */
export function parseOgImagePath(pathname: string): OgPathSubject | 'query' | null {
  if (!pathname.startsWith(SHARE_OG_IMAGE_PATH)) return null;
  const path = pathname.slice(SHARE_OG_IMAGE_PATH.length);
  if (path === '' || path === '/') return 'query';
  if (path === WIKI_ROOT) return { kind: 'site', site: 'wiki' };
  if (path === WORKSHOP_ROOT) return { kind: 'site', site: 'workshop' };

  const entryKind = WIKI_ENTRY_KINDS.find((kind) => path.startsWith(`${wikiWorkshopPath(workshopListPath(kind))}/`));
  if (entryKind) {
    const entryId = parseWorkshopEntrySegment(path.slice(wikiWorkshopPath(workshopListPath(entryKind)).length + 1));
    return entryId && { kind: 'wiki-entry', entryKind, entryId };
  }

  const packageRoot = `${WORKSHOP_ROOT}/packages/`;
  if (!path.startsWith(packageRoot)) return null;
  const [packageSegment = '', releases, version, ...rest] = path.slice(packageRoot.length).split('/');
  const packageId = decodeCanonicalWorkshopRouteSegment(packageSegment);
  if (packageId === null || !WORKSHOP_PACKAGE_ID_PATTERN.test(packageId) || rest.length > 0) return null;
  if (releases === undefined) return { kind: 'package', packageId };
  return releases === 'releases' && version !== undefined && WORKSHOP_RELEASE_VERSION_PATTERN.test(version)
    ? { kind: 'release', packageId, version }
    : null;
}

function queryImagePath(params: Readonly<Record<string, string>>): string {
  return `${SHARE_OG_IMAGE_PATH}?${new URLSearchParams(params).toString()}`;
}

/** The image of a builtin character, or of the share a direct link carries. */
export function characterOgImagePath(
  { name, version, rev, portrait, message, fragment }: Pick<ShareLandingPayload, 'name' | 'version'> & Partial<ShareLandingPayload>,
): string {
  return queryImagePath({
    name,
    version,
    ...(rev ? { rev: String(rev) } : {}),
    ...(portrait ? { portrait } : {}),
    ...(message ? { message } : {}),
    ...(fragment ? { fragment } : {}),
  });
}

/** The image of a stored share, or the expired card once `share` is null. */
export function storedShareOgImagePath(share: string | null): string {
  return queryImagePath(share === null ? { expired: '1' } : { share });
}

/**
 * An image in the language its page renders in. The explicit language makes
 * each language of a resource its own URL, and overrides a sharer's stored
 * language.
 */
export function localizedOgImagePath(imagePath: string, locale: Locale): string {
  const [pathname = '', query = ''] = imagePath.split('?', 2);
  const params = new URLSearchParams(query);
  params.set(SHARE_OG_LOCALE_PARAM, locale);
  return `${pathname}?${params.toString()}`;
}

/** The link-preview fields that show an image: Open Graph's and the large Twitter card's. */
export function ogImageMetadata(image: Readonly<{ path: string; alt: string }>, locale: Locale) {
  const url = localizedOgImagePath(image.path, locale);
  return {
    openGraph: { images: [{ url, ...SHARE_OG_IMAGE_SIZE, alt: image.alt, type: 'image/png' }] },
    twitter: { card: 'summary_large_image' as const, images: [url] },
  };
}
