import semver from 'semver';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { cardDlcs, historicalOwners, injectionId, DAOYUAN_CORE_ID, isBuiltinDlc, isCardOwner, workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import type { WorkshopRelationKind } from '@daoyuan/domain/mod-content/primitives';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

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

type SignedRelations = Readonly<{
  dependencies: Readonly<Record<string, string>>;
  conflicts: Readonly<Record<string, string>>;
}>;

/**
 * One signed declaration as one card reads it. The release keeps its
 * declared ID and range; only the nodes it constrains are interpreted.
 */
export type InterpretedReleaseRelation = Readonly<{
  kind: WorkshopRelationKind;
  declaredId: string;
  range: string;
  /**
   * The nodes the declaration constrains on this card. A conflict with a
   * component whose members the card lacks constrains none: it makes the
   * release ineligible on that card instead.
   */
  targetIds: readonly string[];
}>;

function compareRelations(left: ResolutionRelation, right: ResolutionRelation): number {
  return compareUtf16CodeUnits(left.targetId, right.targetId)
    || compareUtf16CodeUnits(left.range, right.range);
}

type Card = { coreVersion: string; cardManifestHash?: string };

/** Every owner of a component's members on the card, which a relation then names one by one. */
function componentOwners(id: string, card?: Card): readonly string[] | undefined {
  if (id === WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop) return [injectionId];
  return card && historicalOwners(card.coreVersion, id, card.cardManifestHash);
}

/**
 * The one node a dependency constrains. Alternatives such as the status bars
 * cannot all be required: depending on a component several DLCs share, or
 * one the card lacks, constrains the core instead.
 */
function dependencyTargetId(declaredId: string, card?: Card): string {
  if (!isHistoricalCardComponentId(declaredId)) return declaredId;
  const owners = componentOwners(declaredId, card);
  return owners?.length === 1 ? owners[0]! : DAOYUAN_CORE_ID;
}

/** A dependency target before any card is chosen: a historical component constrains the core. */
export function interpretReleaseDependencyTargetId(declaredId: string): string {
  return dependencyTargetId(declaredId);
}

/**
 * Read each signed declaration against one exact card, or without a card
 * when none is chosen. This is the only place a historical component's
 * meaning is decided; every consumer derives its view from it.
 */
export function interpretReleaseRelations(relations: SignedRelations, card?: Card): readonly InterpretedReleaseRelation[] {
  return [
    ...Object.entries(relations.dependencies).map(([declaredId, range]): InterpretedReleaseRelation => ({
      kind: 'dependency', declaredId, range, targetIds: [dependencyTargetId(declaredId, card)],
    })),
    ...Object.entries(relations.conflicts).map(([declaredId, range]): InterpretedReleaseRelation => ({
      kind: 'conflict',
      declaredId,
      range,
      // A conflict names every owner, since installing any of them would conflict.
      targetIds: isHistoricalCardComponentId(declaredId) ? componentOwners(declaredId, card) ?? [] : [declaredId],
    })),
  ];
}

/** Project the signed constraints independently for each attempted card. */
export function normalizeReleaseRelations(relations: SignedRelations, card?: Card): NormalizedReleaseRelations {
  const dependencies = new Map<string, ResolutionRelation>();
  const conflicts = new Map<string, ResolutionRelation>();
  const ineligibleComponentIds: string[] = [];
  for (const { kind, declaredId, range, targetIds } of interpretReleaseRelations(relations, card)) {
    const constraints = kind === 'dependency' ? dependencies : conflicts;
    if (!targetIds.length) ineligibleComponentIds.push(declaredId);
    for (const targetId of targetIds) constraints.set(`${targetId}\u0000${range}`, { targetId, range });
  }
  return {
    dependencies: [...dependencies.values()].sort(compareRelations),
    conflicts: [...conflicts.values()].sort(compareRelations),
    ineligibleComponentIds: ineligibleComponentIds.sort(),
  };
}

/**
 * The registered cards a release or Draft supports by its own `daoyuan.core`
 * dependency: those the range admits. Without a range any registered card
 * satisfies, it gives no card context and every registered card counts.
 */
export function cardsAdmittedBy(coreRange: string | undefined): readonly string[] {
  const admitted = coreRange === undefined || semver.validRange(coreRange) === null
    ? [] : CARD_MANIFEST_CORE_VERSIONS.filter(version => semver.satisfies(version, coreRange));
  return admitted.length ? admitted : CARD_MANIFEST_CORE_VERSIONS;
}

/**
 * One signed declaration read on several cards: the one target that states
 * it identically wherever it matters, and every target it means there. It
 * matters on a card whose version its range admits; a conflict with a
 * component the card lacks also rules that card out whatever the range.
 * Elsewhere any core or built-in target is inert, as the component was.
 * Where it matters on no card, the reading without a card stands. A null
 * `targetId` means no single declaration states the same constraint.
 */
export function relationAcrossCards(
  kind: InterpretedReleaseRelation['kind'],
  declaredId: string,
  range: string,
  coreVersions: readonly string[],
): Readonly<{ targetId: string | null; targetIds: readonly string[] }> {
  const declared = { [declaredId]: range };
  const reading = (coreVersion?: string) => interpretReleaseRelations({
    dependencies: kind === 'dependency' ? declared : {},
    conflicts: kind === 'conflict' ? declared : {},
  }, coreVersion === undefined ? undefined : { coreVersion })[0]!.targetIds;
  const binds = (coreVersion: string) => semver.validRange(range) === null || semver.satisfies(coreVersion, range);
  const readings = coreVersions.flatMap(coreVersion => {
    const targetIds = reading(coreVersion);
    return binds(coreVersion) || !targetIds.length ? [targetIds] : [];
  });
  if (!readings.length) readings.push(reading());
  const targetIds = [...new Set(readings.flat())].sort();
  const single = targetIds.length === 1 && readings.every(ids => ids.length === 1);
  return { targetId: single ? targetIds[0]! : null, targetIds };
}

/**
 * What a release's own relations say about one exact card before any solving.
 * Each operation combines these facts with its own evidence: a version picker
 * needs all of them, while the Registry's ineligibility exemption counts only
 * the cards whose core the release supports.
 */
export type DirectCardRelations = Readonly<{
  /** Every core dependency admits the card version. */
  coreSupported: boolean;
  /** Every built-in dependency names a DLC the card offers, at a version it admits. */
  builtinsOffered: boolean;
  /**
   * A conflict rules the card out: a component whose members the card lacks,
   * or a matching core conflict. A removable built-in never does.
   */
  blocked: boolean;
}>;

export function directCardRelations(relations: NormalizedReleaseRelations, coreVersion: string): DirectCardRelations {
  const admits = ({ range }: ResolutionRelation) => semver.satisfies(coreVersion, range);
  const offered = new Set(cardDlcs(coreVersion).map(({ packageId }) => packageId));
  return {
    coreSupported: relations.dependencies.every(dep => dep.targetId !== DAOYUAN_CORE_ID || admits(dep)),
    builtinsOffered: relations.dependencies.every(dep => !isBuiltinDlc(dep.targetId) || (offered.has(dep.targetId) && admits(dep))),
    blocked: relations.ineligibleComponentIds.length > 0
      || relations.conflicts.some(conflict => conflict.targetId === DAOYUAN_CORE_ID && admits(conflict)),
  };
}

/**
 * How a Registry package record reads against the reserved built-in IDs.
 * Publication never admits one again. A withdrawn record under a built-in ID
 * is retired history: it can still prove what it once installed, but it is
 * never a package candidate and never occupies the card's built-in node. An
 * active record under a built-in ID collides with that node.
 */
export function reservedPackageRecord(packageId: string, withdrawn: boolean): 'external' | 'retired' | 'colliding' {
  if (!isBuiltinDlc(packageId)) return 'external';
  return withdrawn ? 'retired' : 'colliding';
}

/**
 * Whether new relations name only nodes of the active model: the core and
 * packages. Authoring and publication admit nothing else.
 */
export function isActiveRelationTargetId(targetId: string): boolean {
  return targetId === DAOYUAN_CORE_ID || workshopPackageTypeOf(targetId) !== undefined;
}
