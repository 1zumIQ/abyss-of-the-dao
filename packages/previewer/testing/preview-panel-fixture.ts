import {
  localPreviewProjectionSchemaV1,
  type LocalPreviewGraphEdgeViewModelV1,
  type LocalPreviewGraphNodeViewModelV1,
  type LocalPreviewInteractionNodeV1,
} from '@daoyuan/previewer/view-model';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/empty-projection';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

export const packageId = 'dlc:daoyuan.preview_fixture';
export const version = '1.0.0';
export const entries = Array.from({ length: 90 }, (_, index) => ({
  entryId: `entry_018f0000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`,
  kind: 'character' as const,
  ordinal: index,
  defaultEnabled: true,
  label: `Character ${String(index + 1).padStart(2, '0')}`,
}));

const graphNodes: LocalPreviewGraphNodeViewModelV1[] = ([
  { kind: 'package', ownerId: 'dlc:daoyuan.archive_helpers', name: 'Archive helpers' },
  { kind: 'package', ownerId: packageId, name: 'The mountain archive' },
  { kind: 'component', ownerId: 'daoyuan.core', name: 'DaoYuan core' },
] as const).map(({ kind, ownerId, name }) => ({
  nodeId: `${kind}:${ownerId}`,
  kind,
  ownerId,
  packageType: kind === 'package' ? 'dlc' : null,
  componentRole: kind === 'component' ? 'ordinary' : null,
  label: { kind: 'named', name },
  required: kind === 'component',
  canChangeMembership: false,
  membership: { actual: true, proposed: true },
  versions: {
    actual: kind === 'component' ? '51.0.0' : version,
    proposed: kind === 'component' ? '51.0.0' : version,
  },
  availableUpdateVersion: null,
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
  statusLabels: [kind === 'component' ? 'activated' : 'installed'],
}));

const graphEdges: LocalPreviewGraphEdgeViewModelV1[] = graphNodes
  .filter((node) => node.kind === 'package')
  .map(({ nodeId }) => {
    const targetNodeId = 'component:daoyuan.core';
    const declarations = [{ declaredByNodeId: nodeId, targetNodeId, range: '^51.0.0' }];
    return {
      edgeId: `dependency:${nodeId}->${targetNodeId}`,
      kind: 'dependency',
      sourceNodeId: nodeId,
      targetNodeId,
      declarations: { actual: declarations, proposed: declarations },
      change: 'preserved',
      presence: { actual: 'installed', proposed: 'installed' },
      satisfaction: { actual: 'satisfied', proposed: 'satisfied' },
      verification: 'verified',
      attention: 'none',
      statusLabels: ['dependency'],
    };
  });

const emptyProjection = createEmptyLocalPreviewProjectionV1();
export const previewProjection = localPreviewProjectionSchemaV1.parse({
  ...emptyProjection,
  kind: 'resolved',
  packages: graphNodes.filter((node) => node.kind === 'package').map((node) => ({
    packageId: node.ownerId,
    actualVersion: node.versions.actual,
    proposedVersion: node.versions.proposed,
    actual: true,
    proposed: true,
    hardPinned: false,
    intent: null,
  })),
  graph: {
    ...emptyProjection.graph,
    nodes: graphNodes,
    edges: graphEdges,
    verdict: { status: 'verdict', verdict: 'valid', reason: null, diagnosticCodes: [] },
    summary: { ...emptyProjection.graph.summary, nodeCount: graphNodes.length, edgeCount: graphEdges.length },
  },
  diff: { ...emptyProjection.diff, summary: { ...emptyProjection.diff.summary, unchangedNodes: graphNodes.length } },
  overlay: { ...emptyProjection.overlay, state: 'clear' },
});

export const unavailable = async (): Promise<never> => {
  throw new Error('This operation is outside the preview panel fixture.');
};

export const unavailableActions: WorkshopPreviewContextValue['actions'] = {
  activateTavernBridge: unavailable,
  start: unavailable,
  importCardFile: unavailable,
  captureTavernSnapshot: unavailable,
  setPackageIntent: unavailable,
  selectComponent: unavailable,
  repair: unavailable,
  undo: unavailable,
  resetChanges: unavailable,
  applyDirectSwitch: unavailable,
  applyPackageContent: unavailable,
  prepareTavernApply: unavailable,
  applyTavernPrepared: unavailable,
  cancelTavernPrepared: unavailable,
};

export const previewDetails: WorkshopPreviewContextValue['localDetails'] = {
  loadNode: async ({ nodeKind, ownerId }): Promise<LocalPreviewInteractionNodeV1> => {
    const node = graphNodes.find((candidate) => candidate.kind === nodeKind && candidate.ownerId === ownerId);
    if (!node) return unavailable();
    return {
      nodeId: node.nodeId,
      kind: node.kind,
      ownerId: node.ownerId,
      label: node.label,
      packageType: node.packageType,
      versions: { installed: node.versions.actual, next: node.versions.proposed },
      membership: { installed: true, next: true },
      hardPinned: false,
      hardExcluded: false,
      canPinVersion: false,
      canChangeMembership: false,
      required: node.required,
      runtimeStatus: { installed: 'enabled', next: 'enabled' },
      editable: false,
      canResetSwitchDefaults: false,
      canRestoreAllOriginal: false,
      contentStatus: 'exact',
      notice: null,
      entries: ownerId === packageId ? entries.map((entry) => ({
        entryId: entry.entryId,
        title: entry.label,
        kind: entry.kind,
        enabled: { installed: true, next: true, default: true },
        notRunning: false,
        replacesLocalContent: false,
        editable: false,
        canResetSwitchDefault: false,
        content: {
          installedStatus: 'exact',
          nextStatus: 'exact',
          changedFromInstalled: false,
          detailAvailable: false,
          canRestoreOriginal: false,
        },
      })) : [],
    };
  },
  loadEntryContent: unavailable,
};
