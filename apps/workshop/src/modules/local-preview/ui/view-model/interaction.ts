import { z } from 'zod';

import {
  localPreviewPackageContentEntryDetailSchemaV1,
  type LocalPreviewActualEntryV1,
  type LocalPreviewDirectSwitchActionV1,
  type LocalPreviewPackageContentOperationV1,
  type LocalPreviewPackageContentInventoryV1,
  type LocalPreviewPackageContentSelectedEntryDetailV1,
  type LocalPreviewProposalStateV1,
  type LocalPreviewProposedEntryV1,
} from '@/modules/local-preview/domain';

import type { LocalPreviewGraphViewModelV1 } from './graph';
import { localPreviewViewModelProfileV1 } from './profile';
import {
  compareViewModelText,
  freezeLocalPreviewViewModel,
  localPreviewViewModelNodeId,
} from './shared';

const interactionOwnerIdSchema = z.string().min(1).max(512);
const interactionNodeIdSchema = z.string().min(1).max(1_536);
const interactionLabelSchema = z.string().min(1).max(512);
const interactionEntryKindSchema = z.enum([
  'worldbook',
  'character',
  'regex',
  'unknown',
]);
const interactionContentStatusSchema = z.enum([
  'not-applicable',
  'pending-verification',
  'exact',
  'modified',
  'unverified',
  'unverified-withdrawn',
]);

export const localPreviewInteractionEntrySchemaV1 = z.object({
  entryId: interactionOwnerIdSchema,
  kind: interactionEntryKindSchema,
  enabled: z.object({
    installed: z.boolean().nullable(),
    next: z.boolean().nullable(),
    default: z.boolean().nullable(),
  }),
  editable: z.boolean(),
  canResetSwitchDefault: z.boolean(),
  content: z.object({
    installedStatus: interactionContentStatusSchema,
    nextStatus: interactionContentStatusSchema,
    changedFromInstalled: z.boolean(),
    detailAvailable: z.boolean(),
    canRestoreOriginal: z.boolean(),
  }),
  accessibleText: z.string().min(1).max(2_048),
}).readonly();

export const localPreviewInteractionNodeSchemaV1 = z.object({
  nodeId: interactionNodeIdSchema,
  kind: z.enum(['component', 'package']),
  ownerId: interactionOwnerIdSchema,
  title: interactionLabelSchema,
  packageType: z.enum(['dlc', 'mod']).nullable(),
  versions: z.object({
    installed: z.string().min(1).max(64).nullable(),
    next: z.string().min(1).max(64).nullable(),
  }),
  membership: z.object({
    installed: z.boolean(),
    next: z.boolean(),
  }),
  hardPinned: z.boolean(),
  hardExcluded: z.boolean(),
  canPinVersion: z.boolean(),
  canChangeMembership: z.boolean(),
  required: z.boolean(),
  enabled: z.object({
    installed: z.boolean().nullable(),
    next: z.boolean().nullable(),
  }),
  editable: z.boolean(),
  canResetSwitchDefaults: z.boolean(),
  canRestoreAllOriginal: z.boolean(),
  contentStatus: interactionContentStatusSchema,
  entries: z.array(localPreviewInteractionEntrySchemaV1)
    .max(localPreviewViewModelProfileV1.diffEntryItems)
    .readonly(),
}).superRefine((node, context) => {
  if (node.nodeId !== `${node.kind}:${node.ownerId}`) {
    context.addIssue({
      code: 'custom',
      path: ['nodeId'],
      message: 'Interaction node ID must match its owner',
    });
  }
  const entryIds = node.entries.map(({ entryId }) => entryId);
  if (new Set(entryIds).size !== entryIds.length) {
    context.addIssue({
      code: 'custom',
      path: ['entries'],
      message: 'Interaction entry IDs must be unique per node',
    });
  }
}).readonly();

export const localPreviewInteractionProjectionSchemaV1 = z.object({
  schemaVersion: z.literal(1),
  readOnly: z.boolean(),
  nodes: z.array(localPreviewInteractionNodeSchemaV1)
    .max(localPreviewViewModelProfileV1.graphNodes)
    .readonly(),
}).superRefine((projection, context) => {
  const nodeIds = projection.nodes.map(({ nodeId }) => nodeId);
  if (new Set(nodeIds).size !== nodeIds.length) {
    context.addIssue({
      code: 'custom',
      path: ['nodes'],
      message: 'Interaction node IDs must be unique',
    });
  }
  const totalEntries = projection.nodes.reduce(
    (total, node) => total + node.entries.length,
    0,
  );
  if (totalEntries > localPreviewViewModelProfileV1.diffEntryItems) {
    context.addIssue({
      code: 'custom',
      path: ['nodes'],
      message: 'Interaction entries exceed the local preview profile',
    });
  }
}).readonly();

export type LocalPreviewInteractionProjectionV1 = Readonly<z.infer<
  typeof localPreviewInteractionProjectionSchemaV1
>>;
export type LocalPreviewInteractionNodeV1 = Readonly<
  LocalPreviewInteractionProjectionV1['nodes'][number]
>;
export type LocalPreviewInteractionEntryV1 = Readonly<
  LocalPreviewInteractionNodeV1['entries'][number]
>;
export type LocalPreviewInteractionSwitchActionV1 =
  LocalPreviewDirectSwitchActionV1;
export type LocalPreviewInteractionPackageContentActionV1 = Extract<
  LocalPreviewPackageContentOperationV1,
  { kind: 'restore-entry-original' | 'restore-package-original' }
>;
export type LocalPreviewInteractionEntryContentDetailV1 =
  LocalPreviewPackageContentSelectedEntryDetailV1;
export const localPreviewInteractionEntryContentDetailSchemaV1 =
  localPreviewPackageContentEntryDetailSchemaV1;

export type LocalPreviewInteractionProjectionInputV1 = Readonly<{
  state: LocalPreviewProposalStateV1;
  graph: LocalPreviewGraphViewModelV1;
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentInventoryV1>;
  readOnly: boolean;
}>;

type ComparableEntry = Readonly<{
  entryId: string;
  kind: LocalPreviewActualEntryV1['kind'];
  enabled: boolean | null;
  defaultEnabled: boolean | null;
  editable: boolean;
  bindingStatus: LocalPreviewActualEntryV1['bindingStatus'] | null;
}>;

function packageContentKey(packageId: string, version: string): string {
  return `${packageId}\u0000${version}`;
}

function comparableActualEntry(entry: LocalPreviewActualEntryV1): ComparableEntry {
  return {
    entryId: entry.entryId,
    kind: entry.kind,
    enabled: entry.enabled,
    defaultEnabled: entry.defaultEnabled,
    editable: false,
    bindingStatus: entry.bindingStatus,
  };
}

function comparableProposedEntry(
  entry: LocalPreviewProposedEntryV1,
): ComparableEntry {
  return {
    entryId: entry.entryId,
    kind: entry.kind,
    enabled: entry.enabled,
    defaultEnabled: entry.defaultEnabled,
    editable: entry.editable,
    bindingStatus: null,
  };
}

function componentContentStatus(
  entry: ComparableEntry | undefined,
): LocalPreviewInteractionEntryV1['content']['installedStatus'] {
  if (!entry) return 'not-applicable';
  if (entry.bindingStatus === 'exact') return 'exact';
  if (entry.bindingStatus === 'modified') return 'modified';
  return 'unverified';
}

function packageFallbackContentStatus(
  availability: string | null,
): LocalPreviewInteractionEntryV1['content']['installedStatus'] {
  if (availability === 'withdrawn') return 'unverified-withdrawn';
  if (availability === 'available' || availability === 'yanked') {
    return 'pending-verification';
  }
  return 'unverified';
}

function publicContentStatus(
  status: 'exact' | 'modified-package-content' | 'unverified',
): LocalPreviewInteractionEntryV1['content']['installedStatus'] {
  return status === 'modified-package-content' ? 'modified' : status;
}

function nodeEntries(
  input: LocalPreviewInteractionProjectionInputV1,
  node: LocalPreviewGraphViewModelV1['nodes'][number],
): readonly LocalPreviewInteractionEntryV1[] {
  const actualNode = node.kind === 'component'
    ? input.state.actual?.components.find(({ id }) => id === node.ownerId)
    : input.state.actual?.packages.find(({ id }) => id === node.ownerId);
  const proposedNode = node.kind === 'component'
    ? input.state.components.find(({ id }) => id === node.ownerId)
    : input.state.packages.find(({ id }) => id === node.ownerId);
  const actualEntries = new Map((actualNode?.entries ?? []).map((entry) => (
    [entry.entryId, comparableActualEntry(entry)] as const
  )));
  const proposedEntries = new Map((proposedNode?.entries ?? []).map((entry) => (
    [entry.entryId, comparableProposedEntry(entry)] as const
  )));
  const actualVersion = node.versions.actual;
  const inventory = node.kind === 'package' && actualVersion !== null
    ? input.packageContent.get(packageContentKey(node.ownerId, actualVersion))
    : undefined;
  const contentByEntryId = new Map(inventory?.entries.map((entry) => (
    [entry.entryId, entry] as const
  )) ?? []);
  const nodeAllowsEntryEdit = proposedNode?.enabled === true;
  const entryIds = [...new Set([
    ...actualEntries.keys(),
    ...proposedEntries.keys(),
  ])].sort(compareViewModelText);

  return Object.freeze(entryIds.map((entryId): LocalPreviewInteractionEntryV1 => {
    const actual = actualEntries.get(entryId);
    const proposed = proposedEntries.get(entryId);
    const content = contentByEntryId.get(entryId);
    const installedStatus = node.kind === 'component'
      ? componentContentStatus(actual)
      : content
        ? publicContentStatus(content.actualContentStatus)
        : packageFallbackContentStatus(node.availability.actual);
    const nextStatus = node.kind === 'component'
      ? installedStatus
      : content
        ? publicContentStatus(content.proposedContentStatus)
        : packageFallbackContentStatus(node.availability.proposed);
    const editable = !input.readOnly
      && node.membership.proposed
      && nodeAllowsEntryEdit
      && proposed?.editable === true
      && proposed.enabled !== null
      && proposed.defaultEnabled !== null
      && proposed.kind !== 'unknown';
    const detailAvailable = node.kind === 'package'
      && content !== undefined
      && content.actualContentStatus !== 'unverified';
    const canRestoreOriginal = !input.readOnly
      && detailAvailable
      && nextStatus === 'modified';
    const installedEnabled = actual?.enabled ?? null;
    const nextEnabled = proposed?.enabled ?? null;
    const defaultEnabled = proposed?.defaultEnabled ?? actual?.defaultEnabled ?? null;
    return {
      entryId,
      kind: proposed?.kind ?? actual?.kind ?? 'unknown',
      enabled: {
        installed: installedEnabled,
        next: nextEnabled,
        default: defaultEnabled,
      },
      editable,
      canResetSwitchDefault: editable
        && nextEnabled !== defaultEnabled,
      content: {
        installedStatus,
        nextStatus,
        changedFromInstalled: content?.contentChangedFromActual ?? false,
        detailAvailable,
        canRestoreOriginal,
      },
      accessibleText: `${entryId}，当前${installedEnabled === true ? '启用' : installedEnabled === false ? '停用' : '状态待确认'}，调整后${nextEnabled === true ? '启用' : nextEnabled === false ? '停用' : '状态待确认'}，内容${nextStatus === 'modified' ? '有本地修改' : nextStatus === 'exact' ? '与原版一致' : '尚未完成核验'}`,
    };
  }));
}

function nodeContentStatus(
  entries: readonly LocalPreviewInteractionEntryV1[],
): LocalPreviewInteractionNodeV1['contentStatus'] {
  const statuses = entries.map(({ content }) => content.installedStatus);
  if (statuses.includes('unverified-withdrawn')) return 'unverified-withdrawn';
  if (statuses.includes('unverified')) return 'unverified';
  if (statuses.includes('pending-verification')) return 'pending-verification';
  if (statuses.includes('modified')) return 'modified';
  if (statuses.includes('exact')) return 'exact';
  return 'not-applicable';
}

/**
 * Builds the bounded node/entry inventory used by React. Raw local and release
 * content is deliberately absent; selected content is queried separately.
 */
export function createLocalPreviewInteractionProjectionV1(
  input: LocalPreviewInteractionProjectionInputV1,
): LocalPreviewInteractionProjectionV1 {
  const nodes = input.graph.nodes.map((graphNode): LocalPreviewInteractionNodeV1 => {
    const entries = nodeEntries(input, graphNode);
    const proposedNode = graphNode.kind === 'component'
      ? input.state.components.find(({ id }) => id === graphNode.ownerId)
      : input.state.packages.find(({ id }) => id === graphNode.ownerId);
    const editableEntries = (proposedNode?.entries.length ?? 0) > 0
      && proposedNode!.entries.every((entry) => (
        entry.editable
        && entry.defaultEnabled !== null
        && entry.kind !== 'unknown'
      ));
    const editable = !input.readOnly
      && graphNode.membership.actual
      && graphNode.membership.proposed
      && editableEntries;
    return {
      nodeId: localPreviewViewModelNodeId(graphNode.kind, graphNode.ownerId),
      kind: graphNode.kind,
      ownerId: graphNode.ownerId,
      title: graphNode.title,
      packageType: graphNode.packageType,
      versions: {
        installed: graphNode.versions.actual,
        next: graphNode.versions.proposed,
      },
      membership: {
        installed: graphNode.membership.actual,
        next: graphNode.membership.proposed,
      },
      hardPinned: graphNode.hardPinned,
      hardExcluded: graphNode.hardExcluded,
      canPinVersion: !input.readOnly
        && graphNode.kind === 'package'
        && graphNode.membership.proposed
        && graphNode.versions.proposed !== null
        && graphNode.availability.proposed === 'available',
      canChangeMembership: !input.readOnly && graphNode.kind === 'package',
      required: graphNode.required,
      enabled: {
        installed: graphNode.enabled.actual,
        next: graphNode.enabled.proposed,
      },
      editable,
      canResetSwitchDefaults: editable && entries.some(({ enabled }) => (
        enabled.next !== enabled.default
      )),
      canRestoreAllOriginal: !input.readOnly && entries.some(({ content }) => (
        content.canRestoreOriginal
      )),
      contentStatus: nodeContentStatus(entries),
      entries,
    };
  });
  const projection = localPreviewInteractionProjectionSchemaV1.parse({
    schemaVersion: 1,
    readOnly: input.readOnly,
    nodes,
  });
  return freezeLocalPreviewViewModel(projection);
}

export function createEmptyLocalPreviewInteractionProjectionV1(
  readOnly = false,
): LocalPreviewInteractionProjectionV1 {
  return freezeLocalPreviewViewModel(
    localPreviewInteractionProjectionSchemaV1.parse({
    schemaVersion: 1,
    readOnly,
      nodes: [],
    }),
  );
}
