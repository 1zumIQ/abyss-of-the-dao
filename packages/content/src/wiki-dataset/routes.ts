/**
 * Wiki routes of Workshop Datasets. Schema-free, so the request proxy and
 * browser code can import it alone. `/vws` names the Workshop as a source
 * beside the builtin versions; it is no version. Under it each entry kind has
 * one list of every public Workshop entry across packages, which a link may
 * narrow to one package with a query parameter, and detail routes that carry
 * the bare entry UUID, because a Workshop entry ID is globally unique.
 * No Wiki route lies in another zone's URL space or begins with the
 * Workshop base path, which Workshop's Worker routes claim
 * (`@daoyuan/content/zones`). Link to Workshop's own package page,
 * `workshopPackagePagePath` in `@daoyuan/content/workshop-identity`, as a
 * plain anchor. See "IDs, routes and applause compatibility" in
 * docs/architecture/wiki-datasets-and-workshop-publishing.md.
 */

import type { RegisteredVersionKey } from '@daoyuan/content/versioning';
import {
  WORKSHOP_UUID_PATTERN,
  WORKSHOP_UUID_SOURCE,
  WORKSHOP_WIKI_ID_PREFIX,
} from '@daoyuan/content/workshop-identity';

import type { WikiEntryKind } from './identity';

const KIND_SEGMENT = { character: 'characters', lore: 'lore' } as const satisfies Record<WikiEntryKind, string>;
type KindSegment = typeof KIND_SEGMENT[WikiEntryKind];

/** The Workshop source's home, and the prefix of every one of its Wiki pages. */
export const WORKSHOP_WIKI_PATH = '/vws';
const KIND_SEGMENT_SOURCE = `(?:${Object.values(KIND_SEGMENT).join('|')})`;
const WORKSHOP_ENTRY_PATH_PATTERN = new RegExp(
  `^${WORKSHOP_WIKI_PATH}/${KIND_SEGMENT_SOURCE}/${WORKSHOP_UUID_SOURCE}$`,
  'u',
);
/** Pages, embeds, Modal transport and Markdown as published before the source had a prefix of its own. */
const LEGACY_WORKSHOP_PATH_PATTERN = new RegExp(
  `^(?<transport>/(?:embed|modal|md))?/(?<kind>${KIND_SEGMENT_SOURCE})/workshop(?<rest>[/.].*)?$`,
  'u',
);

/**
 * The query parameter that preselects a list's package filter. The page reads
 * it in the browser: a stored list response is the same for every query.
 */
export const WORKSHOP_LIST_PACKAGE_PARAM = 'package';

/** A HEAD request answers 204 while the Wiki serves Workshop pages. */
export const WORKSHOP_WIKI_VISIBILITY_PATH = '/api/v1/workshop-wiki/visibility';

type WorkshopListPath = `${typeof WORKSHOP_WIKI_PATH}/${KindSegment}`;

/** The list of every public Workshop entry of a kind: `/vws/characters` or `/vws/lore`. */
export function workshopListPath(kind: WikiEntryKind): WorkshopListPath {
  return `${WORKSHOP_WIKI_PATH}/${KIND_SEGMENT[kind]}`;
}

/** The list of a kind with its package filter preselected to one package. */
export function workshopListPathOfPackage(
  kind: WikiEntryKind,
  packageId: string,
): `${WorkshopListPath}?${string}` {
  return `${workshopListPath(kind)}?${WORKSHOP_LIST_PACKAGE_PARAM}=${encodeURIComponent(packageId)}`;
}

/** The bare entry UUID of a Workshop entry ID; null for any other ID. */
function entryUuid(entryId: string): string | null {
  if (!entryId.startsWith(WORKSHOP_WIKI_ID_PREFIX)) return null;
  const uuid = entryId.slice(WORKSHOP_WIKI_ID_PREFIX.length);
  return WORKSHOP_UUID_PATTERN.test(uuid) ? uuid : null;
}

/** The Workshop entry ID (`workshop:<uuid>`) a detail route segment names, or null. */
export function parseWorkshopEntrySegment(segment: string): `workshop:${string}` | null {
  return WORKSHOP_UUID_PATTERN.test(segment) ? `${WORKSHOP_WIKI_ID_PREFIX}${segment}` : null;
}

/** A detail route below its kind's list: `/vws/characters/<uuid>` or `/vws/lore/<uuid>`. */
export function workshopEntryPath(
  kind: WikiEntryKind,
  entryId: string,
): `${WorkshopListPath}/${string}` {
  const uuid = entryUuid(entryId);
  if (uuid === null) throw new RangeError(`Not a Workshop Wiki entry ID: ${entryId}`);
  return `${workshopListPath(kind)}/${uuid}`;
}

/**
 * The resource of an entry as an earlier release of its package had it, by
 * that release's version: what a release switch on the entry's page fetches.
 * A path, because a stored response is the same for every query.
 */
export function workshopEntryEditionPath(
  kind: WikiEntryKind,
  entryId: string,
  version: string,
): string {
  const uuid = entryUuid(entryId);
  if (uuid === null) throw new RangeError(`Not a Workshop Wiki entry ID: ${entryId}`);
  return `/api/v1/workshop-entries/${kind}/${uuid}/releases/${encodeURIComponent(version)}`;
}

/**
 * The prefix under which the Wiki serves a detail route as a bare Modal for
 * an embedding host, which talks to it over the `daoyuan-embed` protocol.
 */
export const WIKI_EMBED_PATH_PREFIX = '/embed';

/** A detail route's embed: `/embed/vws/characters/<uuid>` or `/embed/vws/lore/<uuid>`. */
export function workshopEntryEmbedPath(
  kind: WikiEntryKind,
  entryId: string,
): `${typeof WIKI_EMBED_PATH_PREFIX}${WorkshopListPath}/${string}` {
  return `${WIKI_EMBED_PATH_PREFIX}${workshopEntryPath(kind, entryId)}`;
}

/** Whether a public pathname is the Workshop source's home or lies below it. */
export function isWorkshopWikiPath(pathname: string): boolean {
  return pathname === WORKSHOP_WIKI_PATH || pathname.startsWith(`${WORKSHOP_WIKI_PATH}/`);
}

/**
 * The kind whose Workshop list a public pathname is, or lies below: the
 * section of the Wiki a Workshop page belongs to. Null for any other path.
 */
export function workshopRouteKindOfPath(pathname: string): WikiEntryKind | null {
  if (!isWorkshopWikiPath(pathname)) return null;
  const segment = pathname.split('/')[2];
  const kinds = Object.keys(KIND_SEGMENT) as WikiEntryKind[];
  return kinds.find((kind) => KIND_SEGMENT[kind] === segment) ?? null;
}

/**
 * The current path of a Workshop route published as `/<kind>/workshop`, with
 * its embed, Modal or Markdown transport named. Null for any other path.
 * Links in the wild keep the old form, so this reader has no end date.
 */
export function readLegacyWorkshopPath(pathname: string): { transport: string; path: string } | null {
  const groups = LEGACY_WORKSHOP_PATH_PATTERN.exec(pathname)?.groups;
  if (!groups) return null;
  return {
    transport: groups.transport ?? '',
    path: `${WORKSHOP_WIKI_PATH}/${groups.kind}${groups.rest ?? ''}`,
  };
}

/** An entry another one cites, as a link to its own page. */
export type WikiCitedEntryLink = Readonly<{
  title: string;
  path: `/${string}`;
  /** The game version of a builtin entry, which tells same-name entries of two versions apart. */
  version?: RegisteredVersionKey;
}>;

/** Whether a public pathname is a Workshop detail route. */
export function isWorkshopEntryPath(pathname: string): boolean {
  return WORKSHOP_ENTRY_PATH_PATTERN.test(pathname);
}

/** A builtin detail route's kind and raw, still encoded segments. */
export type BuiltinDetailRoute =
  | Readonly<{ kind: 'character'; version: string; name: string }>
  | Readonly<{ kind: 'lore'; version: string; category: string; entry: string }>;

/**
 * Reads `/<version>/characters/<name>` or `/<version>/lore/<category>/<entry>`,
 * the paths `characterPath` and `loreEntryPath` build. The version is whatever
 * the first segment says, except the Workshop source, which is no version;
 * each reader accepts the versions it serves.
 */
export function parseBuiltinDetailPath(pathname: string): BuiltinDetailRoute | null {
  const [root, version, section, ...segments] = pathname.split('/');
  if (root !== '' || !version || isWorkshopWikiPath(pathname) || segments.some((segment) => segment === '')) return null;
  if (section === KIND_SEGMENT.character && segments.length === 1) {
    return { kind: 'character', version, name: segments[0]! };
  }
  if (section === KIND_SEGMENT.lore && segments.length === 2) {
    return { kind: 'lore', version, category: segments[0]!, entry: segments[1]! };
  }
  return null;
}

/** Whether a public pathname is a builtin detail route of a numbered version, published or not. */
export function isBuiltinDetailPath(pathname: string): boolean {
  return /^v\d+$/u.test(parseBuiltinDetailPath(pathname)?.version ?? '');
}
