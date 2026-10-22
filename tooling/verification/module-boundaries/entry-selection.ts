import type {
  ModuleBoundaryConfig,
  ModuleRuntimeKind,
} from './config';

/**
 * A predicate over registered areas. Families built from predicates are
 * resolved into exact ID lists when the configuration loads, so config
 * validation still rejects duplicates and overlaps, and comparisons over every
 * source/target pair stay exact.
 */
export type EntryPredicate = Readonly<{
  /** Owning roots, such as `apps` or `packages/ui`; an area matches when its source root is under one. */
  under: readonly string[];
  runtimeKinds?: readonly ModuleRuntimeKind[];
  /** Leaves out private areas, which stay reachable only through explicit edges. */
  publicEntriesOnly?: true;
}>;

export type RegisteredAreas = Pick<ModuleBoundaryConfig, 'publicEntries' | 'privateAreas'>;

/** Returns the IDs of the matching areas in registration order. */
export function selectEntryIds(
  registered: RegisteredAreas,
  predicate: EntryPredicate,
): string[] {
  const areas = [
    ...registered.publicEntries,
    ...(predicate.publicEntriesOnly ? [] : registered.privateAreas),
  ];
  const ids = areas
    .filter((area) => predicate.under.some((root) => (
      area.sourceRoot === root || area.sourceRoot.startsWith(`${root}/`)
    )))
    .filter((area) => !predicate.runtimeKinds || predicate.runtimeKinds.includes(area.runtimeKind))
    .map(({ id }) => id);
  if (ids.length === 0) {
    throw new Error(`Entry predicate selects no registered area: ${JSON.stringify(predicate)}.`);
  }
  return ids;
}
