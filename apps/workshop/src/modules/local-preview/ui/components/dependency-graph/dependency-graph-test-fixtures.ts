import type {
  LocalPreviewGraphEdgeViewModelV1,
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewGraphViewModelV1,
} from '@/modules/local-preview/ui/view-model';

export function dependencyGraphNodeFixture(
  nodeId: string,
  kind: 'component' | 'package',
): LocalPreviewGraphNodeViewModelV1 {
  const membershipLabel = kind === 'component' ? 'Activated' : 'Installed';
  return {
    nodeId,
    kind,
    ownerId: nodeId.split(':').slice(1).join(':'),
    packageType: kind === 'package' ? 'dlc' : null,
    componentRole: kind === 'component' ? 'ordinary' : null,
    title: nodeId,
    required: kind === 'component',
    canChangeMembership: kind === 'package',
    membership: { actual: true, proposed: true },
    availableUpdateVersion: null,
    versions: { actual: '1.0.0', proposed: '1.0.0' },
    runtimeStatus: { actual: 'enabled', proposed: 'enabled' },
    availability: {
      actual: kind === 'package' ? 'available' : null,
      proposed: kind === 'package' ? 'available' : null,
    },
    change: 'preserved',
    changedEntryCount: 0,
    hardPinned: false,
    hardExcluded: false,
    provenance: kind === 'package' ? 'actual' : null,
    attention: 'none',
    blocked: false,
    diagnosticCodes: [],
    statusTokens: ['actual', 'proposed'],
    statusLabels: [membershipLabel],
    accessibleText: `${nodeId}，${membershipLabel}`,
  };
}

export function dependencyGraphEdgeFixture(
  edgeId: string,
  sourceNodeId: string,
  targetNodeId: string,
  kind: 'dependency' | 'conflict' = 'dependency',
): LocalPreviewGraphEdgeViewModelV1 {
  return {
    edgeId,
    kind,
    sourceNodeId,
    targetNodeId,
    declarations: {
      actual: [{ declaredByNodeId: sourceNodeId, targetNodeId, range: '^1.0.0' }],
      proposed: [{ declaredByNodeId: sourceNodeId, targetNodeId, range: '^1.0.0' }],
    },
    change: 'preserved',
    presence: { actual: 'installed', proposed: 'installed' },
    satisfaction: { actual: 'satisfied', proposed: 'satisfied' },
    verification: 'verified',
    attention: 'none',
    statusLabels: ['Dependencies'],
    accessibleText: `${sourceNodeId} depends on ${targetNodeId}`,
  };
}

/** Two packages sharing one core component form the minimal high-fan-in dependency fixture. */
export function dependencyGraphViewFixture(): LocalPreviewGraphViewModelV1 {
  const nodes = [
    dependencyGraphNodeFixture('package:dlc:daoyuan.alpha', 'package'),
    dependencyGraphNodeFixture('package:dlc:daoyuan.beta', 'package'),
    dependencyGraphNodeFixture('component:daoyuan.core', 'component'),
    dependencyGraphNodeFixture('package:dlc:daoyuan.unrelated', 'package'),
  ];
  const edges = [
    dependencyGraphEdgeFixture(
      'dependency:package:dlc:daoyuan.alpha->component:daoyuan.core',
      'package:dlc:daoyuan.alpha',
      'component:daoyuan.core',
    ),
    dependencyGraphEdgeFixture(
      'dependency:package:dlc:daoyuan.beta->component:daoyuan.core',
      'package:dlc:daoyuan.beta',
      'component:daoyuan.core',
    ),
  ];
  return {
    nodes,
    edges,
    unresolvedRelations: [{
      relationId: 'dependency:package:dlc:daoyuan.alpha->package:dlc:missing',
      kind: 'dependency',
      declaredByNodeId: 'package:dlc:daoyuan.alpha',
      targetOwnerId: 'dlc:missing',
      targetKind: 'package',
      targetNodeId: 'package:dlc:missing',
      ranges: { actual: null, proposed: '^1.0.0' },
      change: 'added',
      verification: 'verified',
      attention: 'blocked',
      accessibleText: 'Dependency targets unrecognized content; action required',
    }],
    componentChoices: [],
    verdict: {
      status: 'verdict',
      verdict: 'invalid',
      reason: null,
      diagnosticCodes: ['DEPENDENCY_CONFLICT'],
    },
    summary: {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      addedNodes: 0,
      removedNodes: 0,
      changedNodes: 0,
      conflictNodes: 2,
      blockedNodes: 2,
      unresolvedRelations: 1,
      accessibleText: 'Dependency graph: 4 nodes and 2 relations',
    },
  };
}
