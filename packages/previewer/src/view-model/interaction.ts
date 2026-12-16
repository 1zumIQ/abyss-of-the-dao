import { z } from 'zod';
import { packageTypeSchemaV1 } from '@daoyuan/domain/mod-content/manifest';
import { workshopContentNameSchema } from '@daoyuan/domain/dymod/content-text';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  installableWorkshopEntryKindsAt,
} from '@daoyuan/domain/entry-content';
import { workshopEntryLabel } from '@daoyuan/domain/entry-content/facts';

import {
  localPreviewPackageContentEntryDetailSchemaV1,
  localPreviewPackageContentKeyV1,
  type LocalPreviewPackageContentOperationV1,
  type LocalPreviewPackageContentInventoryV1,
  type LocalPreviewPackageContentSelectedEntryDetailV1,
} from '@daoyuan/previewer/domain/package-release-content';
import { type LocalPreviewActualEntryV1 } from '@daoyuan/previewer/domain/actual-state';
import {
  type LocalPreviewDirectSwitchActionV1,
  type LocalPreviewProposalStateV1,
  type LocalPreviewProposedEntryV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  hydratedReleaseLookup,
  type HydratedReleaseDocumentClosureV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import { pinnedRegistryLookupV1, type VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';

import { graphStateIndex, type LocalPreviewGraphViewModelV1 } from './graph';
import { localPreviewViewModelProfileV1 } from './profile';
import {
  compareViewModelText,
  freezeLocalPreviewViewModel,
  localPreviewViewModelNodeId,
  localPreviewViewModelNodeLabelSchemaV1,
} from './shared';

const interactionOwnerIdSchema = z.string().min(1).max(512);
const interactionNodeIdSchema = z.string().min(1).max(1_536);
// Installable entries, base-card component entries included (their
// card-manifest kinds use the same names), or `unknown` when neither the
// installed nor the proposed side recognizes the entry.
const interactionEntryKindSchema = z.enum([
  ...installableWorkshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  'unknown',
]);
const interactionContentStatusSchema = z.enum([
  'not-applicable',
  'pending-verification',
  'missing',
  'exact',
  /** An earlier reviewed body that the next apply upgrades to the current one. */
  'outdated',
  'modified',
  'unverified',
  'unverified-withdrawn',
]);

const localPreviewInteractionEntrySchemaV1 = z.object({
  entryId: interactionOwnerIdSchema,
  /** Display title from the original PackageRelease comment or scriptName, or null if unavailable. */
  title: workshopContentNameSchema.min(1).nullable(),
  kind: interactionEntryKindSchema,
  enabled: z.object({
    installed: z.boolean().nullable(),
    next: z.boolean().nullable(),
    default: z.boolean().nullable(),
  }),
  /** An enabled script that Helper's character switch keeps from running. */
  notRunning: z.boolean(),
  /**
   * The selected version replaces this locally modified entry whole, script
   * variables and buttons included.
   */
  replacesLocalContent: z.boolean(),
  editable: z.boolean(),
  canResetSwitchDefault: z.boolean(),
  content: z.object({
    installedStatus: interactionContentStatusSchema,
    nextStatus: interactionContentStatusSchema,
    changedFromInstalled: z.boolean(),
    detailAvailable: z.boolean(),
    canRestoreOriginal: z.boolean(),
  }),
}).readonly();

export const localPreviewInteractionNodeSchemaV1 = z.object({
  nodeId: interactionNodeIdSchema,
  kind: z.enum(['component', 'package']),
  ownerId: interactionOwnerIdSchema,
  label: localPreviewViewModelNodeLabelSchemaV1,
  packageType: packageTypeSchemaV1.nullable(),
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
  runtimeStatus: z.object({
    installed: z.enum(['enabled', 'mixed', 'disabled', 'unknown']).nullable(),
    next: z.enum(['enabled', 'mixed', 'disabled', 'unknown']).nullable(),
  }),
  editable: z.boolean(),
  canResetSwitchDefaults: z.boolean(),
  canRestoreAllOriginal: z.boolean(),
  contentStatus: interactionContentStatusSchema,
  notice: z.object({
    unusedAutomaticPackage: z.boolean(),
    openingPresetCount: z.number().int().nonnegative().safe(),
  }).nullable(),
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

const localPreviewInteractionProjectionSchemaV1 = z.object({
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

type LocalPreviewInteractionProjectionInputV1 = Readonly<{
  state: LocalPreviewProposalStateV1;
  graph: LocalPreviewGraphViewModelV1;
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentInventoryV1>;
  closure?: HydratedReleaseDocumentClosureV1 | null;
  registryIndex?: VerifiedPinnedRegistryIndexV1 | null;
  readOnly: boolean;
}>;

/** All owners in a graph have distinct IDs. Only the selected node needs an entry inventory. */
function indexInteraction(input: LocalPreviewInteractionProjectionInputV1) {
  const { state, graph } = input;
  const owners = graphStateIndex(state);
  const dependencyTargets = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.kind === 'dependency' && edge.sourceNodeId !== edge.targetNodeId
      && edge.declarations.proposed.length) dependencyTargets.add(edge.targetNodeId);
  }
  return {
    ...input,
    actual: (id: string) => owners.actualPackages.get(id) ?? owners.actualComponents.get(id),
    proposed: (id: string) => owners.proposedPackages.get(id) ?? owners.proposedComponents.get(id),
    dependencyTargets,
    registry: input.registryIndex && pinnedRegistryLookupV1(input.registryIndex.current),
  };
}

type InteractionIndex = ReturnType<typeof indexInteraction>;

function componentContentStatus(
  entry: LocalPreviewActualEntryV1 | undefined,
): LocalPreviewInteractionEntryV1['content']['installedStatus'] {
  if (!entry) return 'not-applicable';
  if (entry.bindingStatus === 'exact') return 'exact';
  if (entry.bindingStatus === 'outdated') return 'outdated';
  if (entry.bindingStatus === 'modified') return 'modified';
  return 'unverified';
}

function componentNextContentStatus(
  installedStatus: LocalPreviewInteractionEntryV1['content']['installedStatus'],
  proposedEntry: LocalPreviewProposedEntryV1 | undefined,
): LocalPreviewInteractionEntryV1['content']['nextStatus'] {
  if (!proposedEntry) return 'not-applicable';
  return installedStatus === 'not-applicable' || installedStatus === 'outdated'
    ? 'exact'
    : installedStatus;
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
  input: InteractionIndex,
  node: LocalPreviewGraphViewModelV1['nodes'][number],
): readonly LocalPreviewInteractionEntryV1[] {
  const actualNode = input.actual(node.ownerId);
  const proposedNode = input.proposed(node.ownerId);
  const actualEntries = new Map((actualNode?.entries ?? []).map((entry) => (
    [entry.entryId, entry] as const
  )));
  const proposedEntries = new Map((proposedNode?.entries ?? []).map((entry) => (
    [entry.entryId, entry] as const
  )));
  const actualVersion = node.versions.actual;
  const inventory = node.kind === 'package' && actualVersion !== null
    ? input.packageContent.get(localPreviewPackageContentKeyV1(node.ownerId, actualVersion))
    : undefined;
  const proposedVersion = node.versions.proposed;
  const proposedInventory = node.kind === 'package' && proposedVersion !== null
    ? input.packageContent.get(localPreviewPackageContentKeyV1(node.ownerId, proposedVersion))
    : undefined;
  const entryIds = [...new Set([
    ...actualEntries.keys(),
    ...proposedEntries.keys(),
  ])].sort(compareViewModelText);
  // Prefer the current version inventory's title; use the proposed inventory only when no current version exists.
  const titleByEntryId = new Map<string, string>();
  const componentVersion = proposedVersion ?? actualVersion;
  if (node.kind === 'component' && componentVersion && input.registry) {
    const manifest = input.registry.manifest(componentVersion);
    const component = manifest && input.registry.component(manifest, node.ownerId);
    if (manifest && component) {
      for (const entryId of component.memberEntryIds) {
        const entry = input.registry.entry(manifest, entryId);
        const title = entry?.kind === 'regex' && entry.tavernRegex
          ? entry.tavernRegex.scriptName
          : entry?.provenance === 'source-backed' ? entry.sourceBinding.sourceName : null;
        if (title) titleByEntryId.set(entryId, title);
      }
    }
  }
  const contentByEntryId = new Map<string, LocalPreviewPackageContentInventoryV1['entries'][number]>();
  for (const entry of inventory?.entries ?? []) {
    contentByEntryId.set(entry.entryId, entry);
    if (entry.title) titleByEntryId.set(entry.entryId, entry.title);
  }
  if (proposedInventory !== inventory) {
    for (const entry of proposedInventory?.entries ?? []) {
      if (entry.title && !titleByEntryId.has(entry.entryId)) titleByEntryId.set(entry.entryId, entry.title);
    }
  }
  const packageVersion = actualVersion ?? proposedVersion;
  const release = node.kind === 'package' && packageVersion !== null
    ? hydratedReleaseLookup(input.closure ?? null).get(localPreviewPackageContentKeyV1(node.ownerId, packageVersion))
    : undefined;
  return Object.freeze(entryIds.map((entryId): LocalPreviewInteractionEntryV1 => {
    const actual = actualEntries.get(entryId);
    const proposed = proposedEntries.get(entryId);
    const content = contentByEntryId.get(entryId);
    const releaseEntry = release?.document.entries[entryId];
    const releaseTitle = releaseEntry === undefined ? undefined : workshopEntryLabel(releaseEntry);
    const missing = node.kind === 'package'
      && actual?.enabled === null
      && actual.bindingStatus === 'recognized'
      && actual.defaultEnabled !== null
      && actual.diagnostics.length === 0;
    const restoringMissing = missing && proposed?.source === 'release-default';
    const installedStatus = missing ? 'missing' : node.kind === 'component'
      ? componentContentStatus(actual)
      : content
        ? publicContentStatus(content.actualContentStatus)
        : packageFallbackContentStatus(node.availability.actual);
    const nextStatus = restoringMissing ? 'exact' : missing ? 'missing' : node.kind === 'component'
      ? componentNextContentStatus(
          installedStatus,
          proposed,
        )
      : content
        ? publicContentStatus(content.proposedContentStatus)
        : packageFallbackContentStatus(node.availability.proposed);
    const editable = !input.readOnly
      && node.membership.proposed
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
    const kind = proposed?.kind ?? actual?.kind ?? 'unknown';
    return {
      entryId,
      title: titleByEntryId.get(entryId) ?? (releaseTitle || null),
      kind,
      enabled: {
        installed: installedEnabled,
        next: nextEnabled,
        default: defaultEnabled,
      },
      notRunning: kind === 'script'
        && (proposed ?? actual)?.enabled === true
        && (proposed ?? actual)?.effectiveEnabled === false,
      replacesLocalContent: node.kind === 'package'
        && actualVersion !== null
        && proposedVersion !== null
        && actualVersion !== proposedVersion
        && proposed !== undefined
        && installedStatus === 'modified',
      editable,
      canResetSwitchDefault: editable
        && nextEnabled !== defaultEnabled,
      content: {
        installedStatus,
        nextStatus,
        changedFromInstalled: restoringMissing || (node.kind === 'component'
          ? installedStatus !== nextStatus
          : content?.contentChangedFromActual ?? false),
        detailAvailable,
        canRestoreOriginal,
      },
    };
  }));
}

function nodeContentStatus(
  entries: readonly LocalPreviewInteractionEntryV1[],
): LocalPreviewInteractionNodeV1['contentStatus'] {
  const statuses = entries.map(({ content }) => content.installedStatus);
  if (statuses.includes('unverified-withdrawn')) return 'unverified-withdrawn';
  if (statuses.includes('unverified')) return 'unverified';
  if (statuses.includes('missing')) return 'missing';
  if (statuses.includes('pending-verification')) return 'pending-verification';
  if (statuses.includes('modified')) return 'modified';
  if (statuses.includes('outdated')) return 'outdated';
  if (statuses.includes('exact')) return 'exact';
  return 'not-applicable';
}

function nodeNotice(
  input: InteractionIndex,
  graphNode: LocalPreviewGraphViewModelV1['nodes'][number],
): LocalPreviewInteractionNodeV1['notice'] {
  if (graphNode.kind !== 'package') return null;
  const proposed = input.proposed(graphNode.ownerId);
  const unusedAutomaticPackage = graphNode.membership.proposed
    && proposed?.kind === 'package'
    && proposed.installationOwnership === 'automatic'
    && !input.dependencyTargets.has(graphNode.nodeId);
  const pkg = input.registry?.registryPackage(graphNode.ownerId);
  const version = graphNode.versions.proposed ?? graphNode.versions.actual;
  const openingPresetCount = pkg?.availability === 'available' && version !== null
    ? input.registry?.release(pkg, version)?.counts.openingPresets ?? 0
    : 0;
  return unusedAutomaticPackage || openingPresetCount > 0
    ? { unusedAutomaticPackage, openingPresetCount }
    : null;
}

function interactionNode(
  input: InteractionIndex,
  graphNode: LocalPreviewGraphViewModelV1['nodes'][number],
): LocalPreviewInteractionNodeV1 {
  const entries = nodeEntries(input, graphNode);
  const proposedNode = input.proposed(graphNode.ownerId);
  const editableEntries = (proposedNode?.entries.length ?? 0) > 0
    && proposedNode!.entries.every((entry) => (
      entry.editable
      && entry.defaultEnabled !== null
      && entry.kind !== 'unknown'
    ));
  const editable = !input.readOnly
    && graphNode.membership.proposed
    && editableEntries;
  return {
    nodeId: localPreviewViewModelNodeId(graphNode.kind, graphNode.ownerId),
    kind: graphNode.kind,
    ownerId: graphNode.ownerId,
    label: graphNode.label,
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
    canChangeMembership: !input.readOnly && graphNode.canChangeMembership,
    required: graphNode.required,
    runtimeStatus: {
      installed: graphNode.runtimeStatus.actual,
      next: graphNode.runtimeStatus.proposed,
    },
    editable,
    canResetSwitchDefaults: entries.some(({ canResetSwitchDefault }) => canResetSwitchDefault),
    canRestoreAllOriginal: entries.some(({ content }) => (
      content.canRestoreOriginal
    )),
    contentStatus: nodeContentStatus(entries),
    notice: nodeNotice(input, graphNode),
    entries,
  };
}

/**
 * Builds the bounded node/entry inventory used by React. Raw local and release
 * content is deliberately absent; selected content is queried separately.
 */
export function createLocalPreviewInteractionProjectionV1(
  input: LocalPreviewInteractionProjectionInputV1,
): LocalPreviewInteractionProjectionV1 {
  const index = indexInteraction(input);
  const nodes = input.graph.nodes.map((graphNode) => interactionNode(index, graphNode));
  const projection = localPreviewInteractionProjectionSchemaV1.parse({
    schemaVersion: 1,
    readOnly: input.readOnly,
    nodes,
  });
  return freezeLocalPreviewViewModel(projection);
}

/** Check whole-projection limits once, then build only the requested node's details. */
export function createLocalPreviewInteractionReader(input: LocalPreviewInteractionProjectionInputV1) {
  const nodes = input.graph.nodes;
  if (nodes.length > localPreviewViewModelProfileV1.graphNodes) {
    throw new TypeError('Interaction nodes exceed the local preview profile');
  }
  const index = indexInteraction(input);
  const byId = new Map<string, typeof nodes[number]>();
  let totalEntries = 0;
  for (const node of nodes) {
    byId.set(node.nodeId, node);
    const ids = new Set(index.actual(node.ownerId)?.entries.map(({ entryId }) => entryId));
    for (const { entryId } of index.proposed(node.ownerId)?.entries ?? []) ids.add(entryId);
    totalEntries += ids.size;
  }
  if (totalEntries > localPreviewViewModelProfileV1.diffEntryItems) {
    throw new TypeError('Interaction entries exceed the local preview profile');
  }
  return (kind: LocalPreviewInteractionNodeV1['kind'], ownerId: string) => {
    const graphNode = byId.get(localPreviewViewModelNodeId(kind, ownerId));
    return graphNode === undefined ? null : freezeLocalPreviewViewModel(
      localPreviewInteractionNodeSchemaV1.parse(interactionNode(index, graphNode)),
    );
  };
}
