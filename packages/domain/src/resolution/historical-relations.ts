import { DAOYUAN_CORE_ID, isCardOwner, workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';

/** Only externally published relation targets have package records to lock. */
export function isExternalWorkshopPackage(id: string) {
  return workshopPackageTypeOf(id) !== undefined && !isCardOwner(id);
}

export function builtinDlcNode(packageId: string, version: string) {
  return { packageId, version, dependencies: [{ targetId: DAOYUAN_CORE_ID, range: version }] };
}

export { DAOYUAN_CORE_ID };

/**
 * Whether a relation target names a card component that existed before the
 * card became one core. The identity is judged by its grammar alone, so a
 * component the current card no longer lists is still recognized.
 */
export function isHistoricalCardComponentId(targetId: string): boolean {
  return targetId !== DAOYUAN_CORE_ID
    && targetId.startsWith('daoyuan.')
    && workshopPackageTypeOf(targetId) === undefined;
}

export function interpretReleaseDependencyTargetId(declaredId: string): string {
  if (!isHistoricalCardComponentId(declaredId)) return declaredId;
  return declaredId === WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop
    ? WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId
    : DAOYUAN_CORE_ID;
}

/** One constraint a release places on a node; several may name the same node. */
export type ResolutionRelation = Readonly<{ targetId: string; range: string }>;

/**
 * The relations of one exact release as resolution reads them. A release
 * that conflicts with a card component is ineligible for installation:
 * `ineligibleComponentIds` then lists the offending components.
 */
export type NormalizedReleaseRelations = Readonly<{
  dependencies: readonly ResolutionRelation[];
  conflicts: readonly ResolutionRelation[];
  ineligibleComponentIds: readonly string[];
}>;

function compareRelations(left: ResolutionRelation, right: ResolutionRelation): number {
  return left.targetId < right.targetId ? -1 : left.targetId > right.targetId ? 1
    : left.range < right.range ? -1 : left.range > right.range ? 1 : 0;
}

/**
 * Interprets the verified relations of one exact release. The signed
 * relations themselves are never rewritten; call this only after their
 * evidence was verified.
 *
 * - A dependency on the Workshop character-injection component becomes a
 *   dependency on the official character-pool DLC with the original range.
 *   The DLC supplies the core dependency, so no core constraint is added.
 * - A dependency on any other card component requires `daoyuan.core` to
 *   satisfy the same range.
 * - Every constraint is kept, including several that now name one node and
 *   any explicit core or DLC dependency: the selected version must satisfy
 *   all of them. Identical constraints count once.
 * - A conflict with a card component makes the release ineligible, whatever
 *   its range, the selected switches, the other relations or whether the
 *   component still exists. It is never turned into a core conflict, dropped
 *   or left for the player to work around.
 * - Relations that name the core or a package keep their meaning.
 */
export function normalizeReleaseRelations(relations: Readonly<{
  dependencies: Readonly<Record<string, string>>;
  conflicts: Readonly<Record<string, string>>;
}>): NormalizedReleaseRelations {
  const dependencies = new Map<string, ResolutionRelation>();
  for (const [declaredId, range] of Object.entries(relations.dependencies)) {
    const targetId = interpretReleaseDependencyTargetId(declaredId);
    dependencies.set(`${targetId}\u0000${range}`, { targetId, range });
  }
  const conflicts: ResolutionRelation[] = [];
  const ineligibleComponentIds: string[] = [];
  for (const [targetId, range] of Object.entries(relations.conflicts)) {
    if (isHistoricalCardComponentId(targetId)) ineligibleComponentIds.push(targetId);
    else conflicts.push({ targetId, range });
  }
  return {
    dependencies: [...dependencies.values()].sort(compareRelations),
    conflicts: conflicts.sort(compareRelations),
    ineligibleComponentIds: ineligibleComponentIds.sort(),
  };
}

/**
 * Whether new relations name only nodes of the active model: the core and
 * packages. Authoring and publication admit nothing else.
 */
export function isActiveRelationTargetId(targetId: string): boolean {
  return targetId === DAOYUAN_CORE_ID || workshopPackageTypeOf(targetId) !== undefined;
}
