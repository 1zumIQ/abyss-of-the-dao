/**
 * Wiki routes of Workshop Datasets. Schema-free, so the request proxy and
 * browser code can import it alone. Each entry kind has one list of every
 * public Workshop entry across packages, which a link may narrow to one
 * package with a query parameter, and detail routes under that list that
 * carry the bare entry UUID, because a Workshop entry ID is globally unique.
 * No Wiki route lies in another zone's URL space or begins with the
 * Workshop base path, which Workshop's Worker routes claim
 * (`@daoyuan/content/zones`). Link to Workshop's own package page,
 * `workshopPackagePagePath` in `@daoyuan/content/workshop-identity`, as a
 * plain anchor. See "IDs, routes and applause compatibility" in
 * docs/architecture/wiki-datasets-and-workshop-publishing.md.
 */

import {
  WORKSHOP_UUID_PATTERN,
  WORKSHOP_UUID_SOURCE,
  WORKSHOP_WIKI_ID_PREFIX,
} from '@daoyuan/content/workshop-identity';

import type { WikiEntryKind } from './identity';

const KIND_SEGMENT = { character: 'characters', lore: 'lore' } as const satisfies Record<WikiEntryKind, string>;
type KindSegment = typeof KIND_SEGMENT[WikiEntryKind];

/** The path segment that separates Workshop routes from builtin ones. */
const WORKSHOP_SEGMENT = 'workshop';
const WORKSHOP_ENTRY_PATH_PATTERN = new RegExp(
  `^/(?:${Object.values(KIND_SEGMENT).join('|')})/${WORKSHOP_SEGMENT}/${WORKSHOP_UUID_SOURCE}$`,
  'u',
);

/**
 * The query parameter that preselects a list's package filter. The page reads
 * it in the browser: a stored list response is the same for every query.
 */
export const WORKSHOP_LIST_PACKAGE_PARAM = 'package';

/** A HEAD request answers 204 while the Wiki serves Workshop pages. */
export const WORKSHOP_WIKI_VISIBILITY_PATH = '/api/v1/workshop-wiki/visibility';

/** The list of every public Workshop entry of a kind: `/characters/workshop` or `/lore/workshop`. */
export function workshopListPath(kind: WikiEntryKind): `/${KindSegment}/workshop` {
  return `/${KIND_SEGMENT[kind]}/${WORKSHOP_SEGMENT}`;
}

/** The list of a kind with its package filter preselected to one package. */
export function workshopListPathOfPackage(
  kind: WikiEntryKind,
  packageId: string,
): `/${KindSegment}/workshop?${string}` {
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

/** A detail route below its kind's list: `/characters/workshop/<uuid>` or `/lore/workshop/<uuid>`. */
export function workshopEntryPath(
  kind: WikiEntryKind,
  entryId: string,
): `/${KindSegment}/workshop/${string}` {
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

/** A detail route's embed: `/embed/characters/workshop/<uuid>` or `/embed/lore/workshop/<uuid>`. */
export function workshopEntryEmbedPath(
  kind: WikiEntryKind,
  entryId: string,
): `${typeof WIKI_EMBED_PATH_PREFIX}/${KindSegment}/workshop/${string}` {
  return `${WIKI_EMBED_PATH_PREFIX}${workshopEntryPath(kind, entryId)}`;
}

/**
 * The kind whose Workshop list a public pathname is, or lies below: the
 * section of the Wiki a Workshop page belongs to. Null for any other path.
 */
export function workshopRouteKindOfPath(pathname: string): WikiEntryKind | null {
  const [segment, workshop] = pathname.split('/').filter(Boolean);
  if (workshop !== WORKSHOP_SEGMENT) return null;
  const kinds = Object.keys(KIND_SEGMENT) as WikiEntryKind[];
  return kinds.find((kind) => KIND_SEGMENT[kind] === segment) ?? null;
}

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
 * the first segment says; each reader accepts the versions it serves.
 */
export function parseBuiltinDetailPath(pathname: string): BuiltinDetailRoute | null {
  const [root, version, section, ...segments] = pathname.split('/');
  if (root !== '' || !version || segments.some((segment) => segment === '')) return null;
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
