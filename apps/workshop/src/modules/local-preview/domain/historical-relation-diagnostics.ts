import { alg, Graph } from '@dagrejs/graphlib';
import semver from 'semver';

import {
  requireVerifiedPinnedRegistryIndexV1,
  type VerifiedPinnedRegistryIndexV1,
} from './pinned-registry';
import {
  localPreviewComponentResolutionEnabled,
  type LocalPreviewProposalStateV1,
} from './proposal';
import { deepFreezeLocalPreviewValue } from './actual-state';

export type LocalPreviewHistoricalRelationKindV1 = 'dependency' | 'conflict';

export type LocalPreviewHistoricalRelationNodeKindV1 = 'component' | 'package';

export type LocalPreviewHistoricalRelationVerificationV1 =
  | 'verified'
  | 'core-unverified';

export type LocalPreviewHistoricalRelationActivityV1 =
  | 'active'
  | 'inactive'
  | 'unverified';

export type LocalPreviewHistoricalRelationSatisfactionV1 =
  | 'satisfied'
  | 'missing'
  | 'range-unsatisfied'
  | 'conflicting'
  | 'inactive'
  | 'unverified';

export type LocalPreviewHistoricalRelationDiagnosticCodeV1 =
  | 'DEPENDENCY_MISSING'
  | 'DEPENDENCY_RANGE_UNSATISFIED'
  | 'DECLARED_CONFLICT'
  | 'DEPENDENCY_CYCLE';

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
  activity: LocalPreviewHistoricalRelationActivityV1;
  satisfaction: LocalPreviewHistoricalRelationSatisfactionV1;
  verification: LocalPreviewHistoricalRelationVerificationV1;
  diagnosticCode: Exclude<
    LocalPreviewHistoricalRelationDiagnosticCodeV1,
    'DEPENDENCY_CYCLE'
  > | null;
}>;

export type LocalPreviewHistoricalDependencyCycleV1 = Readonly<{
  nodeIds: readonly string[];
  relations: readonly LocalPreviewHistoricalRelationV1[];
}>;

export type LocalPreviewHistoricalRelationSideAnalysisV1 = Readonly<{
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
  enabled: boolean | null;
  exactRelationAuthority: boolean;
}>;

type RelationMaps = Readonly<{
  dependencies: Readonly<Record<string, string>>;
  conflicts: Readonly<Record<string, string>>;
}>;

function compareBinaryText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function targetKind(id: string): LocalPreviewHistoricalRelationNodeKindV1 {
  return id.startsWith('dlc:') || id.startsWith('mod:')
    ? 'package'
    : 'component';
}

function actualNodes(state: LocalPreviewProposalStateV1): readonly HistoricalRelationNode[] {
  if (!state.actual) return Object.freeze([]);
  return Object.freeze([
    ...state.actual.components.map((component): HistoricalRelationNode => ({
      kind: 'component',
      id: component.id,
      version: component.version,
      enabled: localPreviewComponentResolutionEnabled(component),
      exactRelationAuthority: true,
    })),
    ...state.actual.packages.map((pkg): HistoricalRelationNode => ({
      kind: 'package',
      id: pkg.id,
      version: pkg.selectedRelease?.version ?? null,
      enabled: pkg.enabled,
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
    ...state.components.map((component): HistoricalRelationNode => ({
      kind: 'component',
      id: component.id,
      version: component.version,
      enabled: localPreviewComponentResolutionEnabled(component),
      exactRelationAuthority: true,
    })),
    ...state.packages.map((pkg): HistoricalRelationNode => ({
      kind: 'package',
      id: pkg.id,
      version: pkg.version,
      enabled: pkg.enabled,
      exactRelationAuthority: pkg.availability === 'available'
        || pkg.availability === 'yanked'
        || pkg.availability === 'withdrawn',
    })),
  ]);
}

function relationMaps(
  node: HistoricalRelationNode,
  index: VerifiedPinnedRegistryIndexV1,
): RelationMaps | null {
  if (node.version === null) return null;
  if (node.kind === 'component') {
    const component = index.current.cardManifests
      .find(({ coreVersion }) => coreVersion === node.version)
      ?.components.find(({ id }) => id === node.id);
    return component
      ? { dependencies: component.dependencies, conflicts: component.conflicts }
      : null;
  }
  const release = index.current.packages
    .find(({ packageId }) => packageId === node.id)
    ?.releases.find(({ version }) => version === node.version);
  return release
    ? { dependencies: release.dependencies, conflicts: release.conflicts }
    : null;
}

function relationActivity(
  kind: LocalPreviewHistoricalRelationKindV1,
  source: HistoricalRelationNode,
  target: HistoricalRelationNode | undefined,
): LocalPreviewHistoricalRelationActivityV1 {
  if (source.enabled === false) return 'inactive';
  if (source.enabled === null) return 'unverified';
  if (kind === 'dependency') return 'active';
  if (!target || target.enabled === false) return 'inactive';
  return target.enabled === null ? 'unverified' : 'active';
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
  activity: LocalPreviewHistoricalRelationActivityV1,
  target: HistoricalRelationNode | undefined,
  range: string,
  verification: LocalPreviewHistoricalRelationVerificationV1,
): LocalPreviewHistoricalRelationSatisfactionV1 {
  if (verification === 'core-unverified') return 'unverified';
  if (activity === 'inactive' || activity === 'unverified') return activity;

  if (kind === 'dependency') {
    if (!target || target.enabled === false) return 'missing';
    if (target.enabled === null || !target.exactRelationAuthority) return 'unverified';
    const satisfied = versionSatisfies(target.version, range);
    return satisfied === null
      ? 'unverified'
      : satisfied
        ? 'satisfied'
        : 'range-unsatisfied';
  }

  if (!target || target.enabled === false) return 'inactive';
  if (target.enabled === null || !target.exactRelationAuthority) return 'unverified';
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
  return null;
}

function compareRelations(
  left: LocalPreviewHistoricalRelationV1,
  right: LocalPreviewHistoricalRelationV1,
): number {
  return compareBinaryText(left.kind, right.kind)
    || compareBinaryText(left.declaredBy.id, right.declaredBy.id)
    || compareBinaryText(left.target.id, right.target.id)
    || compareBinaryText(left.range, right.range);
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
    compareBinaryText(left.id, right.id)
  ))) {
    if (source.version === null || !source.exactRelationAuthority) continue;
    const maps = relationMaps(source, index);
    if (!maps) continue;

    for (const kind of ['dependency', 'conflict'] as const) {
      const declarations = kind === 'dependency' ? maps.dependencies : maps.conflicts;
      for (const [targetId, range] of Object.entries(declarations)
        .sort(([left], [right]) => compareBinaryText(left, right))) {
        const target = nodesById.get(targetId);
        const relationTargetKind = targetKind(targetId);
        const verification = coreRelationsUnverified
          && (source.kind === 'component' || relationTargetKind === 'component')
          ? 'core-unverified' as const
          : 'verified' as const;
        const activity = relationActivity(kind, source, target);
        const satisfaction = relationSatisfaction(
          kind,
          activity,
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
          activity,
          satisfaction,
          verification,
          diagnosticCode: diagnosticCode(satisfaction),
        });
      }
    }
  }
  return Object.freeze(relations.sort(compareRelations));
}

function compareIdLists(left: readonly string[], right: readonly string[]): number {
  const sharedLength = Math.min(left.length, right.length);
  for (let index = 0; index < sharedLength; index += 1) {
    const difference = compareBinaryText(left[index]!, right[index]!);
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
    const nodeIds = [...componentIds].sort(compareBinaryText);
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
  ])].sort(compareBinaryText);
  return deepFreezeLocalPreviewValue({
    relations,
    cycles,
    diagnosticCodes,
  }) as LocalPreviewHistoricalRelationSideAnalysisV1;
}

/**
 * Checks already-selected exact releases against one verified pinned Index.
 * It never searches candidates or changes the selection. When the card is not
 * exact, package-to-package facts remain verifiable while every component edge
 * stays explicitly unverified and cannot create a blocking diagnostic.
 */
export function analyzeLocalPreviewHistoricalRelationsV1(input: Readonly<{
  state: LocalPreviewProposalStateV1;
  registryIndex: VerifiedPinnedRegistryIndexV1;
}>): LocalPreviewHistoricalRelationAnalysisV1 {
  const registryIndex = requireVerifiedPinnedRegistryIndexV1(input.registryIndex);
  const coreRelationsUnverified = input.state.actual?.cardContext !== 'exact';
  return deepFreezeLocalPreviewValue({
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
}
