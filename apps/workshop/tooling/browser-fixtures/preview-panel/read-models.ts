import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';

import { consumerDirectoryPageCodec, consumerExactReleasePageCodec, type ConsumerExactReleaseV1, type ConsumerPackagePageV1 } from '@/modules/registry/domain/public-index-query';
import {
  localPreviewProjectionSchemaV1,
  type LocalPreviewGraphEdgeViewModelV1,
  type LocalPreviewGraphNodeViewModelV1,
  type LocalPreviewInteractionNodeV1,
} from '@/modules/local-preview/view-model';
import { createEmptyLocalPreviewProjectionV1 } from '@/modules/local-preview/view-model/empty-projection';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import {
  CONSUMER_RELEASE_ENTRY_PAGE_ITEMS,
  type ConsumerReleaseContentV1,
} from '@/modules/registry/domain/release-document-presentation';
import type { WorkshopConsumerRegistryContextValue } from '@/modules/registry/ui/client/session/WorkshopConsumerRegistryContext';

const packageId = 'dlc:daoyuan.preview_fixture';
const version = '1.0.0';
const entries = Array.from({ length: 90 }, (_, index) => ({
  entryId: `entry_018f0000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`,
  kind: 'character' as const,
  ordinal: index,
  defaultEnabled: true,
  label: `Character ${String(index + 1).padStart(2, '0')}`,
}));
const dependencies = Array.from({ length: 8 }, (_, index) => ({
  targetId: `daoyuan.dependency_${index + 1}`,
  range: '>=1.0.0 <2.0.0',
}));
const conflicts = Array.from({ length: 8 }, (_, index) => ({
  targetId: `daoyuan.conflict_${index + 1}`,
  range: '<3.0.0',
}));

export const release = {
  packageId,
  version,
  type: 'dlc',
  publisher: null,
  displayName: 'The mountain archive',
  summary: 'Ninety characters, their histories, and the connections between them.',
  tags: ['character', 'gameplay'],
  publishedAt: '2026-10-18T00:00:00.000000Z',
  availability: 'available',
  contentCounts: { openingPresets: 0, worldbook: 0, character: entries.length, regex: 0, styles: 0, assets: 0 },
  relationCounts: { dependencies: dependencies.length, conflicts: conflicts.length },
  relations: { dependencies, conflicts, totalCount: dependencies.length + conflicts.length, truncated: false },
  artifact: { sha256: 'a'.repeat(64), byteLength: 2_048, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
} satisfies ConsumerExactReleaseV1;

const history: ConsumerPackagePageV1['history'] = {
  packageId,
  type: 'dlc',
  releases: [version, '0.9.0', '0.8.0'].map((releaseVersion) => ({
    version: releaseVersion,
    displayName: release.displayName,
    summary: release.summary,
    tags: release.tags,
    publishedAt: release.publishedAt,
    availability: 'available',
  })),
};

export const releasePage = consumerExactReleasePageCodec.encode({
  package: {
    packageId,
    type: 'dlc',
    publisher: null,
    latestRelease: release,
  },
  release,
  history,
});

const directoryPage = consumerDirectoryPageCodec.encode({
  items: [{
    packageId,
    type: 'dlc',
    publisher: null,
    latestRelease: release,
    recentAvailableVersions: history.releases.map((item) => item.version),
    thumbnail: null,
  }],
  nextCursor: null,
});

const graphNodes: LocalPreviewGraphNodeViewModelV1[] = ([
  { kind: 'package', ownerId: 'dlc:daoyuan.archive_helpers', name: 'Archive helpers' },
  { kind: 'package', ownerId: packageId, name: release.displayName },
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

const overview: ConsumerReleaseContentV1 = {
  packageId,
  version,
  availability: 'available',
  readme: { preview: null, totalByteLength: 0, truncated: false, allowedImageUrls: [] },
  entries: { items: entries.slice(0, CONSUMER_RELEASE_ENTRY_PAGE_ITEMS), totalCount: entries.length, truncated: true },
  assets: { items: [], totalCount: 0, truncated: false },
  styles: { items: [], totalCount: 0, truncated: false },
  relations: release.relations,
};

export const unavailable = async (): Promise<never> => {
  throw new Error('This operation is outside the preview panel fixture.');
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

export const registry: WorkshopConsumerRegistryContextValue = {
  status: 'ready',
  failureReason: null,
  registrySnapshotSource: 'current',
  readOnly: false,
  consumerRegistry: {
    query: async (query) => {
      if (query.kind === 'directory') return { kind: 'directory', projection: directoryPage };
      if (query.kind !== 'exact-release') return unavailable();
      return { kind: 'exact-release', projection: releasePage };
    },
  },
  releaseContent: {
    matchesEntries: unavailable,
    open: async () => overview,
    query: async (_packageId, _version, view) => {
      if (view.kind !== 'entries') return unavailable();
      const items = entries.slice(view.offset, view.offset + CONSUMER_RELEASE_ENTRY_PAGE_ITEMS);
      const nextOffset = view.offset + items.length;
      return {
        kind: 'entries',
        projection: {
          packageId,
          version,
          offset: view.offset,
          items,
          totalCount: entries.length,
          nextOffset: nextOffset < entries.length ? nextOffset : null,
        },
      };
    },
  },
  retry: unavailable,
  copyPinnedBytesForPreview: unavailable,
};
