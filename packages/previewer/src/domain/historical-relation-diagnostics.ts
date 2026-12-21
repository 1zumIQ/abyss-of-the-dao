import { cardDlcs, workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import { alg, Graph } from '@dagrejs/graphlib';
import {
  builtinDlcNode,
  directCardRelations,
  interpretReleaseRelations,
  normalizeReleaseRelations,
  DAOYUAN_CORE_ID,
  type ResolutionRelation,
} from '@daoyuan/domain/resolution/historical-relations';
import semver from 'semver';
import { isRegistryReleaseContentSupported, registryReleaseRuntimeEntryCount } from '@daoyuan/domain/registry/snapshot';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import {
  pinnedRegistryLookupV1,
  type VerifiedPinnedRegistryIndexV1,
} from './pinned-registry';
import type { LocalPreviewProposalStateV1 } from './proposal';
import { deepFreezeLocalPreviewValue } from './actual-state';

export function releaseSupportsCoreVersion(
  release: { contentVersion?: number; counts?: Readonly<Record<string, number>>; dependencies: Readonly<Record<string, string>>; conflicts: Readonly<Record<string, string>> },
  coreVersion: string,
): boolean {
  if (release.contentVersion !== undefined && !isRegistryReleaseContentSupported({ contentVersion: release.contentVersion })) return false;
  if (release.counts !== undefined && registryReleaseRuntimeEntryCount(release.counts) === 0) return false;
  const card = directCardRelations(normalizeReleaseRelations(release, { coreVersion }), coreVersion);
  return card.coreSupported && card.builtinsOffered && !card.blocked;
}

type LocalPreviewHistoricalRelationKindV1 = 'dependency' | 'conflict';

/**
 * `component` names a card component of a release published before the
 * single core; it appears only as the target of a conflict that makes that
 * release ineligible.
 */
type LocalPreviewHistoricalRelationNodeKindV1 = 'core' | 'package' | 'component';

type LocalPreviewHistoricalRelationVerificationV1 =
  | 'verified'
  | 'core-unverified';

type LocalPreviewHistoricalRelationPresenceV1 =
  | 'installed'
  | 'unverified';

export type LocalPreviewHistoricalRelationSatisfactionV1 =
  | 'satisfied'
  | 'missing'
  | 'range-unsatisfied'
  | 'conflicting'
  | 'ineligible'
  | 'unverified';

export const localPreviewHistoricalRelationDiagnosticCodesV1 = [
  'DEPENDENCY_MISSING',
  'DEPENDENCY_RANGE_UNSATISFIED',
  'DECLARED_CONFLICT',
  'RELEASE_INELIGIBLE',
  'DEPENDENCY_CYCLE',
] as const;

export type LocalPreviewHistoricalRelationDiagnosticCodeV1 =
  typeof localPreviewHistoricalRelationDiagnosticCodesV1[number];

export type LocalPreviewHistoricalRelationV1 = Readonly<{
  kind: LocalPreviewHistoricalRelationKindV1;
  declaredBy: Readonly<{
    kind: LocalPreviewHistoricalRelationNodeKindV1;
    id: string;
    version: string;
  }>;
  target: Readonly<{
    kind: LocalPreviewHistoricalRelationNodeKindV1;
    id: string;
    version: string | null;
  }>;
  range: string;
  /**
   * The card components a release published before the single core declared
   * where this card reads them as `target`: the signed declarations, kept
   * beside their interpretation. Absent when the release names the target.
   */
  declaredAs?: readonly string[];
  presence: LocalPreviewHistoricalRelationPresenceV1;
  satisfaction: LocalPreviewHistoricalRelationSatisfactionV1;
  verification: LocalPreviewHistoricalRelationVerificationV1;
  diagnosticCode: Exclude<
    LocalPreviewHistoricalRelationDiagnosticCodeV1,
    'DEPENDENCY_CYCLE'
  > | null;
}>;

type LocalPreviewHistoricalDependencyCycleV1 = Readonly<{
  nodeIds: readonly string[];
  relations: readonly LocalPreviewHistoricalRelationV1[];
}>;

type LocalPreviewHistoricalRelationSideAnalysisV1 = Readonly<{
  relations: readonly LocalPreviewHistoricalRelationV1[];
  cycles: readonly LocalPreviewHistoricalDependencyCycleV1[];
  diagnosticCodes: readonly LocalPreviewHistoricalRelationDiagnosticCodeV1[];
}>;

export type LocalPreviewHistoricalRelationAnalysisV1 = Readonly<{
  actual: LocalPreviewHistoricalRelationSideAnalysisV1;
  proposed: LocalPreviewHistoricalRelationSideAnalysisV1;
}>;

type HistoricalRelationNode = Readonly<{
  kind: LocalPreviewHistoricalRelationNodeKindV1;
  id: string;
  version: string | null;
  exactRelationAuthority: boolean;
}>;

/** One constraint as this card reads it, with the component it was declared as. */
type CardRelation = ResolutionRelation & Readonly<{ kind: LocalPreviewHistoricalRelationKindV1; declaredAs?: readonly string[] }>;

type RelationMaps = Readonly<{
  relations: readonly CardRelation[];
  /** Conflicts with a component the card lacks, by their signed range. */
  ineligible: readonly ResolutionRelation[];
}>;

function targetKind(id: string): LocalPreviewHistoricalRelationNodeKindV1 {
  return id === DAOYUAN_CORE_ID
    ? 'core'
    : workshopPackageTypeOf(id) !== undefined ? 'package' : 'component';
}

function actualNodes(state: LocalPreviewProposalStateV1): readonly HistoricalRelationNode[] {
  if (!state.actual) return Object.freeze([]);
  return Object.freeze([
    ...(state.actual.core === null ? [] : [{
      kind: 'core' as const,
      id: state.actual.core.id,
      version: state.actual.core.version,
      exactRelationAuthority: true,
    }]),
    ...state.actual.packages.map((pkg): HistoricalRelationNode => ({
      kind: 'package',
      id: pkg.id,
      version: pkg.selectedRelease?.version ?? null,
      exactRelationAuthority: pkg.selectedRelease !== null && (
        pkg.selectedRelease.availability === 'available'
        || pkg.selectedRelease.availability === 'yanked'
        || pkg.selectedRelease.availability === 'withdrawn'
      ),
    })),
  ]);
}

function proposedNodes(
  state: LocalPreviewProposalStateV1,
): readonly HistoricalRelationNode[] {
  return Object.freeze([
    ...(state.core === null ? [] : [{
      kind: 'core' as const,
      id: state.core.id,
      version: state.core.version,
      exactRelationAuthority: true,
    }]),
    ...state.packages.map((pkg): HistoricalRelationNode => ({
      kind: 'package',
      id: pkg.id,
      version: pkg.version,
      exactRelationAuthority: pkg.availability === 'available'
        || pkg.availability === 'yanked'
        || pkg.availability === 'withdrawn',
    })),
  ]);
}

function relationMaps(
  node: HistoricalRelationNode,
  index: VerifiedPinnedRegistryIndexV1, coreVersion?: string | null,
): RelationMaps | null {
  // The core relates to nothing; only packages declare relations.
  if (node.version === null || node.kind !== 'package') return null;
  const card = index.current.cardManifests.find(item => item.coreVersion === node.version);
  if (card && cardDlcs(card.coreVersion).some(item => item.packageId === node.id)) {
    const { dependencies } = builtinDlcNode(node.id, node.version);
    return { relations: dependencies.map(relation => ({ kind: 'dependency', ...relation })), ineligible: [] };
  }
  const lookup = pinnedRegistryLookupV1(index.current);
  const registryPackage = lookup.registryPackage(node.id);
  const release = registryPackage && lookup.release(registryPackage, node.version);
  if (!release) return null;
  // Identical constraints count once, as resolution counts them. A target the
  // release names itself needs no component to explain it.
  const relations = new Map<string, { kind: LocalPreviewHistoricalRelationKindV1; targetId: string; range: string; declaredAs?: string[] }>();
  const ineligible: ResolutionRelation[] = [];
  for (const { kind, declaredId, range, targetIds } of interpretReleaseRelations(release, coreVersion ? { coreVersion } : undefined)) {
    if (!targetIds.length) ineligible.push({ targetId: declaredId, range });
    for (const targetId of targetIds) {
      const key = [kind, targetId, range].join('\u0000');
      const relation = relations.get(key) ?? { kind, targetId, range, declaredAs: [] };
      if (targetId === declaredId) delete relation.declaredAs;
      else relation.declaredAs?.push(declaredId);
      relations.set(key, relation);
    }
  }
  return {
    relations: [...relations.values()].map(({ declaredAs, ...relation }) => ({
      ...relation, ...(declaredAs?.length && { declaredAs: declaredAs.sort(compareUtf16CodeUnits) }),
    })),
    ineligible,
  };
}

function relationPresence(
  source: HistoricalRelationNode,
): LocalPreviewHistoricalRelationPresenceV1 {
  return source.exactRelationAuthority ? 'installed' : 'unverified';
}

function versionSatisfies(version: string | null, range: string): boolean | null {
  if (
    version === null
    || semver.valid(version) === null
    || semver.validRange(range) === null
  ) {
    return null;
  }
  return semver.satisfies(version, range);
}

function relationSatisfaction(
  kind: LocalPreviewHistoricalRelationKindV1,
  presence: LocalPreviewHistoricalRelationPresenceV1,
  target: HistoricalRelationNode | undefined,
  range: string,
  verification: LocalPreviewHistoricalRelationVerificationV1,
): LocalPreviewHistoricalRelationSatisfactionV1 {
  if (verification === 'core-unverified') return 'unverified';
  if (presence === 'unverified') return presence;

  if (kind === 'dependency') {
    if (!target) return 'missing';
    if (!target.exactRelationAuthority) return 'unverified';
    const satisfied = versionSatisfies(target.version, range);
    return satisfied === null
      ? 'unverified'
      : satisfied
        ? 'satisfied'
        : 'range-unsatisfied';
  }

  if (!target) return 'satisfied';
  if (!target.exactRelationAuthority) return 'unverified';
  const conflicting = versionSatisfies(target.version, range);
  return conflicting === null
    ? 'unverified'
    : conflicting
      ? 'conflicting'
      : 'satisfied';
}

function diagnosticCode(
  satisfaction: LocalPreviewHistoricalRelationSatisfactionV1,
): LocalPreviewHistoricalRelationV1['diagnosticCode'] {
  if (satisfaction === 'missing') return 'DEPENDENCY_MISSING';
  if (satisfaction === 'range-unsatisfied') {
    return 'DEPENDENCY_RANGE_UNSATISFIED';
  }
  if (satisfaction === 'conflicting') return 'DECLARED_CONFLICT';
  if (satisfaction === 'ineligible') return 'RELEASE_INELIGIBLE';
  return null;
}

function compareRelations(
  left: LocalPreviewHistoricalRelationV1,
  right: LocalPreviewHistoricalRelationV1,
): number {
  return compareUtf16CodeUnits(left.kind, right.kind)
    || compareUtf16CodeUnits(left.declaredBy.id, right.declaredBy.id)
    || compareUtf16CodeUnits(left.target.id, right.target.id)
    || compareUtf16CodeUnits(left.range, right.range);
}

function buildRelations(
  nodes: readonly HistoricalRelationNode[],
  index: VerifiedPinnedRegistryIndexV1,
  coreRelationsUnverified: boolean,
): readonly LocalPreviewHistoricalRelationV1[] {
  const nodesById = new Map<string, HistoricalRelationNode>();
  for (const node of nodes) {
    if (nodesById.has(node.id)) {
      throw new TypeError('Local preview relation nodes must have unique owner IDs');
    }
    nodesById.set(node.id, node);
  }

  const relations: LocalPreviewHistoricalRelationV1[] = [];
  for (const source of [...nodes].sort((left, right) => (
    compareUtf16CodeUnits(left.id, right.id)
  ))) {
    if (source.version === null || !source.exactRelationAuthority) continue;
    const maps = relationMaps(source, index, nodesById.get(DAOYUAN_CORE_ID)?.version);
    if (!maps) continue;

    for (const { kind, targetId, range, declaredAs } of maps.relations) {
      const target = nodesById.get(targetId);
      const relationTargetKind = targetKind(targetId);
      const verification = coreRelationsUnverified && relationTargetKind === 'core'
        ? 'core-unverified' as const
        : 'verified' as const;
      const presence = relationPresence(source);
      const satisfaction = relationSatisfaction(
        kind,
        presence,
        target,
        range,
        verification,
      );
      relations.push({
        kind,
        declaredBy: {
          kind: source.kind,
          id: source.id,
          version: source.version,
        },
        target: {
          kind: relationTargetKind,
          id: targetId,
          version: target?.version ?? null,
        },
        range,
        ...(declaredAs !== undefined && { declaredAs }),
        presence,
        satisfaction,
        verification,
        diagnosticCode: diagnosticCode(satisfaction),
      });
    }
    // An unknown or mixed component cannot safely be excluded.
    const presence = relationPresence(source);
    for (const { targetId: componentId, range } of maps.ineligible) {
      const satisfaction = presence === 'unverified' ? 'unverified' as const : 'ineligible' as const;
      relations.push({
        kind: 'conflict',
        declaredBy: { kind: source.kind, id: source.id, version: source.version },
        target: { kind: 'component', id: componentId, version: null },
        range,
        presence,
        satisfaction,
        verification: 'verified',
        diagnosticCode: diagnosticCode(satisfaction),
      });
    }
  }
  return Object.freeze(relations.sort(compareRelations));
}

function compareIdLists(left: readonly string[], right: readonly string[]): number {
  const sharedLength = Math.min(left.length, right.length);
  for (let index = 0; index < sharedLength; index += 1) {
    const difference = compareUtf16CodeUnits(left[index]!, right[index]!);
    if (difference !== 0) return difference;
  }
  return left.length - right.length;
}

function findCycles(
  relations: readonly LocalPreviewHistoricalRelationV1[],
): readonly LocalPreviewHistoricalDependencyCycleV1[] {
  const activeDependencies = relations.filter((relation) => (
    relation.kind === 'dependency'
    && relation.verification === 'verified'
    && (
      relation.satisfaction === 'satisfied'
      || relation.satisfaction === 'range-unsatisfied'
    )
  ));
  const graph = new Graph({ directed: true, multigraph: false });
  for (const relation of activeDependencies) {
    graph.setNode(relation.declaredBy.id);
    graph.setNode(relation.target.id);
    graph.setEdge(relation.declaredBy.id, relation.target.id);
  }

  const cycles = alg.findCycles(graph).map((componentIds) => {
    const nodeIds = [...componentIds].sort(compareUtf16CodeUnits);
    const nodeIdSet = new Set(nodeIds);
    return {
      nodeIds,
      relations: activeDependencies.filter((relation) => (
        nodeIdSet.has(relation.declaredBy.id)
        && nodeIdSet.has(relation.target.id)
      )),
    };
  }).sort((left, right) => compareIdLists(left.nodeIds, right.nodeIds));

  return Object.freeze(cycles);
}

function analyzeSide(
  nodes: readonly HistoricalRelationNode[],
  index: VerifiedPinnedRegistryIndexV1,
  coreRelationsUnverified: boolean,
): LocalPreviewHistoricalRelationSideAnalysisV1 {
  const relations = buildRelations(nodes, index, coreRelationsUnverified);
  const cycles = findCycles(relations);
  const diagnosticCodes = [...new Set([
    ...relations.flatMap(({ diagnosticCode: code }) => code === null ? [] : [code]),
    ...(cycles.length > 0 ? ['DEPENDENCY_CYCLE' as const] : []),
  ])].sort(compareUtf16CodeUnits);
  return deepFreezeLocalPreviewValue({
    relations,
    cycles,
    diagnosticCodes,
  }) as LocalPreviewHistoricalRelationSideAnalysisV1;
}

/**
 * Checks already-selected exact releases against one verified pinned Index.
 * It never searches candidates or changes the selection. When the card is not
 * exact, package-to-package facts remain verifiable while every core edge
 * stays explicitly unverified and cannot create a blocking diagnostic.
 * Historical relations are read as the single core reads them.
 */
const analyses = new WeakMap<LocalPreviewProposalStateV1, Readonly<{
  registryIndex: VerifiedPinnedRegistryIndexV1;
  analysis: LocalPreviewHistoricalRelationAnalysisV1;
}>>();

export function analyzeLocalPreviewHistoricalRelationsV1(input: Readonly<{
  state: LocalPreviewProposalStateV1;
  registryIndex: VerifiedPinnedRegistryIndexV1;
}>): LocalPreviewHistoricalRelationAnalysisV1 {
  const registryIndex = input.registryIndex;
  const remembered = analyses.get(input.state);
  if (remembered?.registryIndex === registryIndex) return remembered.analysis;
  const coreRelationsUnverified = input.state.actual?.cardContext !== 'exact';
  const analysis = deepFreezeLocalPreviewValue({
    actual: analyzeSide(
      actualNodes(input.state),
      registryIndex,
      coreRelationsUnverified,
    ),
    proposed: analyzeSide(
      proposedNodes(input.state),
      registryIndex,
      coreRelationsUnverified,
    ),
  }) as LocalPreviewHistoricalRelationAnalysisV1;
  // The verdict and the graph analyze the same frozen state; a frozen state
  // cannot change, so its analysis is kept for it.
  if (Object.isFrozen(input.state)) {
    analyses.set(input.state, Object.freeze({ registryIndex, analysis }));
  }
  return analysis;
}
