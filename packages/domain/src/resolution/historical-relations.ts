import { historicalOwners, injectionId, DAOYUAN_CORE_ID, isCardOwner, workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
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

/** A dependency target before any card is chosen: a historical component constrains the core. */
export function interpretReleaseDependencyTargetId(declaredId: string): string {
  if (!isHistoricalCardComponentId(declaredId)) return declaredId;
  return componentOwners(declaredId)?.[0] ?? DAOYUAN_CORE_ID;
}

/** One constraint a release places on a node; several may name the same node. */
export type ResolutionRelation = Readonly<{ targetId: string; range: string }>;

/**
 * Only conflicts with a component whose members a card lacks are
 * unconditionally ineligible. The solver evaluates all other ranges on the
 * selected graph.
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

type Card = { coreVersion: string; cardManifestHash?: string };

/** Every owner of a component's members on the card, which a relation then names one by one. */
function componentOwners(id: string, card?: Card): readonly string[] | undefined {
  if (id === WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop) return [injectionId];
  return card && historicalOwners(card.coreVersion, id, card.cardManifestHash);
}

/** Project the signed constraints independently for each attempted card. */
export function normalizeReleaseRelations(relations: Readonly<{
  dependencies: Readonly<Record<string, string>>;
  conflicts: Readonly<Record<string, string>>;
}>, card?: Card): NormalizedReleaseRelations {
  const dependencies = new Map<string, ResolutionRelation>();
  for (const [declaredId, range] of Object.entries(relations.dependencies)) {
    // Alternatives such as the status bars cannot all be required: depending
    // on a component several DLCs share constrains the core instead.
    const owners = isHistoricalCardComponentId(declaredId) ? componentOwners(declaredId, card) : [declaredId];
    const targetId = owners?.length === 1 ? owners[0]! : DAOYUAN_CORE_ID;
    dependencies.set(`${targetId}\u0000${range}`, { targetId, range });
  }
  const conflicts = new Map<string, ResolutionRelation>();
  const ineligibleComponentIds: string[] = [];
  for (const [declaredId, range] of Object.entries(relations.conflicts)) {
    const targetIds = isHistoricalCardComponentId(declaredId) ? componentOwners(declaredId, card) : [declaredId];
    if (!targetIds) ineligibleComponentIds.push(declaredId);
    for (const targetId of targetIds ?? []) conflicts.set(`${targetId}\u0000${range}`, { targetId, range });
  }
  return {
    dependencies: [...dependencies.values()].sort(compareRelations),
    conflicts: [...conflicts.values()].sort(compareRelations),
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
