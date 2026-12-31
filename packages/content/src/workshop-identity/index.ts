/**
 * The ID grammar Workshop issues and the Wiki reads: package types and IDs,
 * how a package ID composes and splits, publisher IDs, and the IDs Wiki
 * Datasets give their entries. Every schema, route parser and key builder
 * takes its pattern from here; none restates one.
 * It also holds the one route-segment decoder and Workshop package page path
 * that both the Wiki and Workshop use, and the paths of the Workshop pages
 * that other zones link to or frame. Schema-free, so a request proxy and
 * browser code can import it alone; the pathnames of published release
 * objects, which need SemVer and Zod, are in `./release-object-pathname`.
 */

import { isBuiltinDlc } from './bundles';
import { ZONE_PATHS } from '@daoyuan/content/zones';

/**
 * The package types, in the order Workshop lists them. Frozen with the ID
 * grammar below: versioned schemas read this list, so another type would be
 * a new grammar and new schema versions, not an edit here.
 */
export const DAOYUAN_CORE_ID = 'daoyuan.core' as const;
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

/** One physical or declared entry within an owner, independent of release version. */
export function workshopEntryKey(target: Readonly<{ packageId: string; entryId: string }>): string {
  return `${target.packageId}\u0000${target.entryId}`;
}

const PACKAGE_LOCAL_NAME = '[a-z][a-z0-9]*(?:_[a-z0-9]+)*';
const PUBLISHER_ID = 'pub_v[1-9]\\d*_[0-9a-f]{32}';
/** Every DLC is official: its name begins with this namespace where a MOD's begins with its publisher ID. */
const DLC_NAMESPACE = 'daoyuan';
const DLC_PACKAGE_NAME = `${DLC_NAMESPACE}\\.${PACKAGE_LOCAL_NAME}`;
const MOD_PACKAGE_NAME = `${PUBLISHER_ID}\\.${PACKAGE_LOCAL_NAME}`;
const LOWERCASE_UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const LOWERCASE_UUID_V7 = '[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

function whole(source: string): RegExp {
  return new RegExp(`^(?:${source})$`, 'u');
}

export const WORKSHOP_PUBLISHER_ID_PATTERN = whole(PUBLISHER_ID);

const CARD_ID_NAME = '[\\p{L}\\p{N}_-]+(?:\\.[\\p{L}\\p{N}_-]+)*';

/** The ID of a card's component or Entry Group, `daoyuan.<name>`, whose name may be dotted. */
export const CARD_COMPONENT_ID_PATTERN = whole(`${DLC_NAMESPACE}\\.${CARD_ID_NAME}`);

/** The ID of a built-in card entry, `daoyuan.<kind>.<name>`. The first group is the kind, which `kind` admits. */
export function builtinEntryIdPattern(kind: string): RegExp {
  return whole(`${DLC_NAMESPACE}\\.(${kind})\\.${CARD_ID_NAME}`);
}

/** The local name that ends a package's name, as a new package's creation input takes it alone. */
export const WORKSHOP_PACKAGE_LOCAL_NAME_PATTERN = whole(PACKAGE_LOCAL_NAME);

/**
 * The longest local name a new package may take. Workshop has applied it to
 * every package it created, and the database checked it as well until
 * `20261105101157_contract_codec_validation` left formats to the codecs, so
 * no stored or published package ID has a longer local name. The patterns
 * here do not apply it: versioned schemas read them and never bounded the
 * name, so the cap is only a creation input's.
 */
export const WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH = 64;

/** `<name>` of a package: `daoyuan.<local>` for a DLC, `<publisherId>.<local>` for a mod. */
export const WORKSHOP_DLC_PACKAGE_NAME_PATTERN = whole(DLC_PACKAGE_NAME);
export const WORKSHOP_MOD_PACKAGE_NAME_PATTERN = whole(MOD_PACKAGE_NAME);

/** A package ID is its type, a colon and its name. */
export const WORKSHOP_DLC_PACKAGE_ID_PATTERN = whole(`dlc:${DLC_PACKAGE_NAME}`);
export const WORKSHOP_MOD_PACKAGE_ID_PATTERN = whole(`mod:${MOD_PACKAGE_NAME}`);
export const WORKSHOP_PACKAGE_ID_PATTERN = whole(`dlc:${DLC_PACKAGE_NAME}|mod:${MOD_PACKAGE_NAME}`);

function workshopPackageId(type: WorkshopPackageType, name: string): string {
  return `${type}:${name}`;
}

/**
 * The ID of the DLC with this local name, `dlc:daoyuan.<localName>`. The
 * database derives the `package_id` it stores the same way.
 */
export function workshopDlcPackageId(localName: string): string {
  return workshopPackageId('dlc', `${DLC_NAMESPACE}.${localName}`);
}

/**
 * The ID of a publisher's MOD with this local name,
 * `mod:<publisherId>.<localName>`. The database derives the `package_id` it
 * stores the same way.
 */
export function workshopModPackageId(publisherId: string, localName: string): string {
  return workshopPackageId('mod', `${publisherId}.${localName}`);
}

/** The name that follows the type of a package ID; decode the ID first. */
export function workshopPackageNameOf(packageId: string): string {
  return packageId.slice(packageId.indexOf(':') + 1);
}

/**
 * The local name that ends a package ID, the part its author chose: `snow`
 * for `mod:<publisherId>.snow`, `core` for `dlc:daoyuan.core`. Pages show a
 * package by it; two publishers' packages may share one, so code that names
 * one package keeps the whole ID. Decode the ID first.
 */
export function workshopPackageLocalNameOf(packageId: string): string {
  const name = workshopPackageNameOf(packageId);
  return name.slice(name.indexOf('.') + 1);
}

/** The publisher ID that begins the name of a MOD package ID; decode the ID first. */
export function workshopPublisherIdOf(modPackageId: string): string {
  const name = workshopPackageNameOf(modPackageId);
  const separator = name.indexOf('.');
  return separator === -1 ? name : name.slice(0, separator);
}

/**
 * A publisher ID shortened for a page that has no name for its publisher:
 * the hexadecimal run kept at both ends, `pub_v1_0c55…738a`. Pages name a
 * publisher by the name the Registry publishes from their Discord account;
 * this stands in only where that name is unknown.
 */
export function workshopPublisherIdAbbreviation(publisherId: string): string {
  return publisherId.replace(/[0-9a-f]{12,}$/u, (run) => `${run.slice(0, 4)}…${run.slice(-4)}`);
}

/** Whether a package ID names a MOD of this publisher: it begins `mod:<publisherId>.`. */
export function isWorkshopPackageIdOfPublisher(packageId: string, publisherId: string): boolean {
  return packageId.startsWith(workshopModPackageId(publisherId, ''));
}

/**
 * Whether a package's stated identity names one package: its ID is its type
 * and name, and a MOD's name begins with its publisher ID. Manifests and
 * release documents state all of them; the patterns check each one alone.
 */
export function isDerivedWorkshopPackageIdentity(
  identity:
    | Readonly<{ type: 'dlc'; id: string; name: string }>
    | Readonly<{ type: 'mod'; id: string; name: string; publisherId: string }>,
): boolean {
  return identity.id === workshopPackageId(identity.type, identity.name)
    && (identity.type === 'dlc' || isWorkshopPackageIdOfPublisher(identity.id, identity.publisherId));
}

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

/** The ID a package gives an image: `asset_` and the UUIDv7 Workshop issued, stored bare like an entry's. */
const WORKSHOP_ASSET_ID_PREFIX = 'asset_';
export const WORKSHOP_ASSET_ID_PATTERN = whole(`${WORKSHOP_ASSET_ID_PREFIX}${LOWERCASE_UUID_V7}`);

/**
 * The document ID of a stored UUID, and the stored UUID of a document ID.
 * None of these validates: decode the ID with its pattern first.
 */
export function workshopEntryId(uuid: string): string {
  return `${WORKSHOP_RELEASE_ENTRY_ID_PREFIX}${uuid}`;
}

export function workshopEntryUuid(entryId: string): string {
  return entryId.slice(WORKSHOP_RELEASE_ENTRY_ID_PREFIX.length);
}

export function workshopAssetId(uuid: string): string {
  return `${WORKSHOP_ASSET_ID_PREFIX}${uuid}`;
}

export function workshopAssetUuid(assetId: string): string {
  return assetId.slice(WORKSHOP_ASSET_ID_PREFIX.length);
}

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

/** The Workshop's own XML sitemap, which the site's `robots.txt` names beside the Wiki's. */
export const WORKSHOP_SITEMAP_PATH = '/workshop/sitemap.xml';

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
/** Where the running Workshop reports its database's columns to the next version's deployment gate. */
export const WORKSHOP_DATABASE_COLUMNS_PATH = '/workshop/api/healthz/database';

/** The paths a Workshop embed reports when its content is missing or failed to render. */
export const WORKSHOP_EMBED_NOT_FOUND_PATH = `${WORKSHOP_EMBED_ROOT}/not-found` as const;
export const WORKSHOP_EMBED_ERROR_PATH = `${WORKSHOP_EMBED_ROOT}/error` as const;

export function isCardOwner(packageId: string): boolean {
  return packageId === DAOYUAN_CORE_ID || isBuiltinDlc(packageId);
}

export {
  registeredCardHash, historicalOwners, injectionId, declaresInjection, injectionForCard, cardDlcs, installedBuiltinDlcsOn, effectiveBuiltinDlcs, builtinDlcDefinitions, builtinDlcsForManifest, isBuiltinDlc,
  bundleOwnerByEntryId, bundleUid, cardBundles, cardBuiltinRegexes, builtinDlcs,
  BUILTIN_DLC_CORE_VERSIONS, BUNDLE_CORE_VERSION, hasFullBuiltinDlcs, builtinDlcOffers,
} from './bundles';
