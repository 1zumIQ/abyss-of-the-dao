/**
 * Wiki routes of Workshop Datasets. Schema-free, so the request proxy and
 * browser code can import it alone. A list route selects its Dataset by the
 * encoded package ID that Workshop's own `/workshop/packages/<packageId>`
 * page uses; a detail route carries the bare entry UUID, because a Workshop
 * entry ID is globally unique. No Wiki route begins with `/workshop`: the
 * Workshop Worker owns that prefix. See "IDs, routes and applause
 * compatibility" in docs/architecture/wiki-datasets-and-workshop-publishing.md.
 */

export type WorkshopEntryRouteKind = 'character' | 'lore';

/** The path segment that separates Workshop detail routes from builtin ones. */
const WORKSHOP_DETAIL_SEGMENT = 'workshop';
const WORKSHOP_ENTRY_ID_PREFIX = 'workshop:';

/**
 * Workshop's canonical package ID grammar (`workshopDymodPackageIdSchemaV1`
 * of `@daoyuan/domain/dymod/identity-contracts`), restated without a schema.
 */
const WORKSHOP_PACKAGE_ID_PATTERN =
  /^(?:dlc:daoyuan\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*|mod:pub_v[1-9]\d*_[0-9a-f]{32}\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*)$/u;
const ENTRY_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

const CATEGORY_SEGMENT_ESCAPE = '~';
const CATEGORY_SEGMENT_ESCAPED_SLASH = '~2F';

/**
 * Route params may arrive decoded or with one canonical percent-encoded
 * layer. Accept either; reject anything that is not exactly one canonical
 * layer.
 */
function decodeCanonicalSegment(value: string): string | null {
  if (!value.includes('%')) return value;
  try {
    const decoded = decodeURIComponent(value);
    return encodeURIComponent(decoded) === value ? decoded : null;
  } catch {
    return null;
  }
}

function packageSegment(packageId: string): string {
  return encodeURIComponent(packageId);
}

/** The package ID a route segment names, or null for a segment that cannot name one. */
export function parseWorkshopPackageSegment(segment: string): string | null {
  const packageId = decodeCanonicalSegment(segment);
  return packageId !== null && WORKSHOP_PACKAGE_ID_PATTERN.test(packageId) ? packageId : null;
}

/** The package gallery: its character entries. */
export function workshopPackagePath(packageId: string): `/packages/${string}` {
  return `/packages/${packageSegment(packageId)}`;
}

export function workshopPackageLorePath(packageId: string): `/packages/${string}/lore` {
  return `${workshopPackagePath(packageId)}/lore`;
}

/** A Lore category is open text; `/` and the escape are escaped so the segment stays one segment. */
function categoryRouteParam(category: string): string {
  return category
    .replaceAll(CATEGORY_SEGMENT_ESCAPE, `${CATEGORY_SEGMENT_ESCAPE}${CATEGORY_SEGMENT_ESCAPE}`)
    .replaceAll('/', CATEGORY_SEGMENT_ESCAPED_SLASH);
}

export function workshopPackageLoreCategoryPath(
  packageId: string,
  category: string,
): `/packages/${string}/lore/${string}` {
  return `${workshopPackageLorePath(packageId)}/${encodeURIComponent(categoryRouteParam(category))}`;
}

/** Whether a route segment names this Lore category canonically. */
export function isWorkshopLoreCategorySegment(segment: string, category: string): boolean {
  const param = categoryRouteParam(category);
  // A decoded param may itself contain `%`, so compare it before decoding a layer.
  return segment === param || decodeCanonicalSegment(segment) === param;
}

/** The bare entry UUID of a Workshop entry ID; null for any other ID. */
function entryUuid(entryId: string): string | null {
  if (!entryId.startsWith(WORKSHOP_ENTRY_ID_PREFIX)) return null;
  const uuid = entryId.slice(WORKSHOP_ENTRY_ID_PREFIX.length);
  return ENTRY_UUID_PATTERN.test(uuid) ? uuid : null;
}

/** The Workshop entry ID (`workshop:<uuid>`) a detail route segment names, or null. */
export function parseWorkshopEntrySegment(segment: string): `workshop:${string}` | null {
  return ENTRY_UUID_PATTERN.test(segment) ? `${WORKSHOP_ENTRY_ID_PREFIX}${segment}` : null;
}

/** A detail route: `/characters/workshop/<uuid>` or `/lore/workshop/<uuid>`. */
export function workshopEntryPath(
  kind: WorkshopEntryRouteKind,
  entryId: string,
): `/${'characters' | 'lore'}/workshop/${string}` {
  const uuid = entryUuid(entryId);
  if (uuid === null) throw new RangeError(`Not a Workshop Wiki entry ID: ${entryId}`);
  return `/${kind === 'character' ? 'characters' : 'lore'}/${WORKSHOP_DETAIL_SEGMENT}/${uuid}`;
}

/** Whether a public pathname is a Workshop detail route. */
export function isWorkshopEntryPath(pathname: string): boolean {
  return /^\/(?:characters|lore)\/workshop\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
    .test(pathname);
}

/** Workshop's own package page, owned by the Workshop Worker; link to it as a plain anchor. */
export function workshopPackagePagePath(packageId: string): `/workshop/packages/${string}` {
  return `/workshop/packages/${packageSegment(packageId)}`;
}
