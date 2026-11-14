/**
 * The ID grammar Workshop issues and the Wiki reads: package types and IDs,
 * publisher IDs, and the IDs Wiki Datasets give their entries. Every schema,
 * route parser and key builder takes its pattern from here; none restates one.
 * It also holds the one route-segment decoder and Workshop package page path
 * that both the Wiki and Workshop use, and the paths of the Workshop pages
 * that other zones link to or frame. Schema-free, so a request proxy and
 * browser code can import it alone; the pathnames of published release
 * objects, which need SemVer and Zod, are in `./release-object-pathname`.
 */

import { ZONE_PATHS } from '@daoyuan/content/zones';

/**
 * The package types, in the order Workshop lists them. Frozen with the ID
 * grammar below: versioned schemas read this list, so another type would be
 * a new grammar and new schema versions, not an edit here.
 */
export const WORKSHOP_PACKAGE_TYPES = Object.freeze(['mod', 'dlc'] as const);
export type WorkshopPackageType = typeof WORKSHOP_PACKAGE_TYPES[number];

/**
 * The type a package ID names before its colon, or undefined for a value
 * without a package type namespace. It reads only the namespace: decode the
 * ID with a pattern below first, and the result is never undefined.
 */
export function workshopPackageTypeOf(value: string): WorkshopPackageType | undefined {
  return WORKSHOP_PACKAGE_TYPES.find((type) => value.startsWith(`${type}:`));
}

const PACKAGE_LOCAL_NAME = '[a-z][a-z0-9]*(?:_[a-z0-9]+)*';
const PUBLISHER_ID = 'pub_v[1-9]\\d*_[0-9a-f]{32}';
const DLC_PACKAGE_NAME = `daoyuan\\.${PACKAGE_LOCAL_NAME}`;
const MOD_PACKAGE_NAME = `${PUBLISHER_ID}\\.${PACKAGE_LOCAL_NAME}`;
const LOWERCASE_UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const LOWERCASE_UUID_V7 = '[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

function whole(source: string): RegExp {
  return new RegExp(`^(?:${source})$`, 'u');
}

export const WORKSHOP_PUBLISHER_ID_PATTERN = whole(PUBLISHER_ID);

/** `<name>` of a package: `daoyuan.<local>` for a DLC, `<publisherId>.<local>` for a mod. */
export const WORKSHOP_DLC_PACKAGE_NAME_PATTERN = whole(DLC_PACKAGE_NAME);
export const WORKSHOP_MOD_PACKAGE_NAME_PATTERN = whole(MOD_PACKAGE_NAME);

/** A package ID is its type, a colon and its name. */
export const WORKSHOP_DLC_PACKAGE_ID_PATTERN = whole(`dlc:${DLC_PACKAGE_NAME}`);
export const WORKSHOP_MOD_PACKAGE_ID_PATTERN = whole(`mod:${MOD_PACKAGE_NAME}`);
export const WORKSHOP_PACKAGE_ID_PATTERN = whole(`dlc:${DLC_PACKAGE_NAME}|mod:${MOD_PACKAGE_NAME}`);

/**
 * A UUID the registry stores (an entry, a release, a Wiki revision), as the
 * Wiki and its editor name it: lowercase and
 * hyphenated, the form PostgreSQL prints. Workshop issues UUIDv7; the Wiki
 * reads whatever UUID the registry stored and does not restate the version.
 */
export const WORKSHOP_UUID_SOURCE = LOWERCASE_UUID;
export const WORKSHOP_UUID_PATTERN = whole(LOWERCASE_UUID);
/** A UUIDv7 as Workshop issues it, such as a package record ID: lowercase and hyphenated. */
export const WORKSHOP_UUID_V7_SOURCE = LOWERCASE_UUID_V7;

/**
 * The ID a release gives an entry: `entry_` and the UUIDv7 Workshop issued.
 * The registry stores that UUID bare, and the Wiki names the entry by it.
 */
export const WORKSHOP_RELEASE_ENTRY_ID_PREFIX = 'entry_';
export const WORKSHOP_RELEASE_ENTRY_ID_SOURCE = `${WORKSHOP_RELEASE_ENTRY_ID_PREFIX}${LOWERCASE_UUID_V7}`;
export const WORKSHOP_RELEASE_ENTRY_ID_PATTERN = whole(WORKSHOP_RELEASE_ENTRY_ID_SOURCE);

/** Prefix of a Workshop Dataset ID (`workshop:<packageId>`) and a Workshop entry ID (`workshop:<uuid>`). */
export const WORKSHOP_WIKI_ID_PREFIX = 'workshop:';
/** Prefix of a builtin Dataset ID (`builtin:<versionKey>`). */
export const BUILTIN_WIKI_DATASET_ID_PREFIX = 'builtin:';
/** Prefix of a builtin entry ID (`wiki:<number>`). */
export const BUILTIN_WIKI_ENTRY_ID_PREFIX = 'wiki:';

export const WORKSHOP_WIKI_ENTRY_ID_PATTERN = whole(`${WORKSHOP_WIKI_ID_PREFIX}${LOWERCASE_UUID}`);

/**
 * Route params may arrive decoded or with one canonical percent-encoded
 * layer, as Next page params can. Accept either; reject anything that is not
 * exactly one canonical layer. The caller validates the decoded ID.
 */
export function decodeCanonicalWorkshopRouteSegment(value: string): string | null {
  if (!value.includes('%')) return value;
  try {
    const decoded = decodeURIComponent(value);
    return encodeURIComponent(decoded) === value ? decoded : null;
  } catch {
    return null;
  }
}

/**
 * Workshop's pages that other zones and capabilities link to, frame or
 * compare, owned by the Workshop Worker. The path builders encode IDs and
 * versions the caller has already decoded; they do not validate again.
 */
export function workshopPackagePagePath(
  packageId: string,
): `${typeof ZONE_PATHS.workshop.basePath}/packages/${string}` {
  return `${ZONE_PATHS.workshop.basePath}/packages/${encodeURIComponent(packageId)}`;
}

export function workshopExactReleasePagePath(
  packageId: string,
  version: string,
): `${typeof ZONE_PATHS.workshop.basePath}/packages/${string}/releases/${string}` {
  return `${workshopPackagePagePath(packageId)}/releases/${encodeURIComponent(version)}`;
}

const WORKSHOP_EMBED_ROOT = `${ZONE_PATHS.workshop.basePath}/embed` as const;

/** The embed page of one release entry, which the Terms Widget and the Registry's preview frame. */
export function workshopModalEntryEmbedPath(
  packageId: string,
  version: string,
  entryId: string,
): string {
  return `${WORKSHOP_EMBED_ROOT}/packages/${encodeURIComponent(packageId)}`
    + `/releases/${encodeURIComponent(version)}/entries/${encodeURIComponent(entryId)}`;
}

/** The embed page that hands Character Creator the opening-preset directory. */
export const WORKSHOP_OPENING_PRESETS_EMBED_PATH = `${WORKSHOP_EMBED_ROOT}/opening-presets` as const;

/** The paths a Workshop embed reports when its content is missing or failed to render. */
export const WORKSHOP_EMBED_NOT_FOUND_PATH = `${WORKSHOP_EMBED_ROOT}/not-found` as const;
export const WORKSHOP_EMBED_ERROR_PATH = `${WORKSHOP_EMBED_ROOT}/error` as const;
