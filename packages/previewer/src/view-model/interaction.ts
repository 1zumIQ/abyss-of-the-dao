import { isBuiltinDlc } from '@daoyuan/content/workshop-identity';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import { z } from 'zod';
import { packageTypeSchemaV1 } from '@daoyuan/domain/mod-content/manifest';
import { workshopContentNameSchema, workshopContentTextSchema } from '@daoyuan/domain/dymod/content-text';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  installableWorkshopEntryKindsAt,
} from '@daoyuan/domain/entry-content';
import { isWorkshopReplacementEntry, workshopEntryLabel } from '@daoyuan/domain/entry-content/facts';

import {
  localPreviewPackageContentEntryDetailSchemaV1,
  localPreviewPackageContentKeyV1,
  packageContentFieldIdSchema,
  type LocalPreviewPackageContentOperationV1,
  type LocalPreviewPackageContentInventoryV1,
  type LocalPreviewPackageContentSelectedEntryDetailV1,
} from '@daoyuan/previewer/domain/package-release-content';
import { summarizeCardEntryGroup, planCardEntryGroupSwitches } from '@daoyuan/domain/card-manifest';
import { localPreviewReplacementTargetKey, type LocalPreviewReplacementPreview } from '@daoyuan/previewer/domain/replacements';
import { localPreviewEntryTarget, type LocalPreviewActualEntryV1 } from '@daoyuan/previewer/domain/actual-state';
import {
  isAutomaticDependency,
  localPreviewEntryGroupMembersV1,
  type LocalPreviewDirectSwitchActionV1,
  type LocalPreviewProposalStateV1,
  type LocalPreviewProposedEntryV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  hydratedReleaseLookup,
  type HydratedReleaseDocumentClosureV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import { pinnedRegistryLookupV1, type VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';

import { graphReplacementTargetSchema, nodeKindSchema, replacementPatchFailureSchema, runtimeStatusSchema, type LocalPreviewGraphViewModelV1 } from './contracts';
import { graphStateIndex, } from './graph';
import type { LocalPreviewReplacementTargetViewModel } from './replacements';
import { localPreviewViewModelProfileV1 } from './profile';
import {
  freezeLocalPreviewViewModel,
  localPreviewViewModelNodeId,
  localPreviewViewModelNodeLabelSchemaV1,
} from './shared';

const interactionOwnerIdSchema = z.string().min(1).max(512);
const interactionNodeIdSchema = z.string().min(1).max(1_536);
// Installable entries, the core's built-in entries included (their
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
  'modified',
  'unverified',
  'unverified-withdrawn',
]);

/** Providers and fields an entry row names before the rest are only counted. */
export const LOCAL_PREVIEW_INTERACTION_REPLACEMENT_LIST_LIMIT_V1 = 4;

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
  /**
   * The local edit of a built-in entry no patch touches, which a restore
   * replaces with the published original. Null when there is none.
   */
  originalRestore: z.object({
    target: graphReplacementTargetSchema.shape.target,
    pending: z.boolean(),
  }).nullable(),
  /**
   * The entry is an in-place replacement target: other packages' patches set
   * its content. Null for an entry no patch touches, in either configuration.
   */
  replacement: z.object({
    target: graphReplacementTargetSchema.shape.target,
    status: graphReplacementTargetSchema.shape.status,
    change: graphReplacementTargetSchema.shape.change,
    providerCount: z.number().int().nonnegative().safe(),
    /** Providers in merge order, the first few by name and exact version. */
    providers: z.array(z.object({
      label: localPreviewViewModelNodeLabelSchemaV1,
      version: z.string().min(1).max(64),
    })).max(LOCAL_PREVIEW_INTERACTION_REPLACEMENT_LIST_LIMIT_V1).readonly(),
    /** The fields the merged result changes from the published original, or contests; the first few. */
    pointers: z.array(z.string().max(1_536)).max(LOCAL_PREVIEW_INTERACTION_REPLACEMENT_LIST_LIMIT_V1).readonly(),
    conflicting: z.boolean(),
    conflictLine: z.number().int().positive().optional(),
    baseVersion: graphReplacementTargetSchema.shape.ownerVersion.optional(),
    rebasedFrom: graphReplacementTargetSchema.shape.rebasedFrom,
    /** Why the first invalid patch fails. */
    failure: replacementPatchFailureSchema.optional(),
    observation: graphReplacementTargetSchema.shape.observation,
    restorePending: graphReplacementTargetSchema.shape.restorePending,
    canRestore: graphReplacementTargetSchema.shape.canRestore,
  }).nullable(),
}).readonly();

const interactionEntryGroupSchema = z.object({
  id: interactionOwnerIdSchema,
  displayName: workshopContentNameSchema.min(1),
  description: z.string().max(2_000),
  memberEntryIds: z.array(interactionOwnerIdSchema).readonly(),
  enabledCount: z.number().int().nonnegative().safe(),
  totalCount: z.number().int().nonnegative().safe(),
  /** Members the proposal cannot read or switch: missing from the card or not located. */
  unavailableEntryIds: z.array(interactionOwnerIdSchema).readonly(),
  /** Whether each batch would change at least one editable member's switch. */
  canEnableAll: z.boolean(),
  canDisableAll: z.boolean(),
  canRestoreDefaults: z.boolean(),
}).readonly();

/** One `replace` entry this package provides, which patches another entry in place. */
const interactionPatchSchema = z.object({
  /** The patch's own entry ID; it has no switch or ordering slot. */
  entryId: interactionOwnerIdSchema,
  version: z.string().min(1).max(64),
  target: z.object({ packageId: interactionOwnerIdSchema, entryId: interactionOwnerIdSchema }),
  targetLabel: localPreviewViewModelNodeLabelSchemaV1,
  status: z.enum(['merged', 'original-unavailable', 'invalid-patch', 'conflict', 'invalid-result', 'original']),
  change: z.enum(['added', 'changed', 'preserved', 'removed']),
  /** Every provider of the same target, this one included. */
  providerCount: z.number().int().positive().safe(),
}).readonly();

export const localPreviewInteractionNodeSchemaV1 = z.object({
  nodeId: interactionNodeIdSchema,
  kind: nodeKindSchema,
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
    installed: runtimeStatusSchema.nullable(),
    next: runtimeStatusSchema.nullable(),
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
  /** The core's Entry Groups: browsing and batch switch edits only, never stored. Empty for packages. */
  entryGroups: z.array(interactionEntryGroupSchema)
    .max(localPreviewViewModelProfileV1.diffEntryItems)
    .readonly(),
  /** The in-place replacements a package provides, in target order. Empty for the core. */
  patches: z.array(interactionPatchSchema)
    .max(localPreviewViewModelProfileV1.replacementTargets)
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
export type LocalPreviewInteractionPackageContentActionV1 = LocalPreviewPackageContentOperationV1;
// Only a selected replacement transfers the combined body, and the published original it changes, out of the Worker.
export const localPreviewReplacementBodySchema = z.object({
  target: graphReplacementTargetSchema.shape.target,
  original: workshopContentTextSchema,
  body: workshopContentTextSchema,
});
export type LocalPreviewReplacementBody = z.infer<typeof localPreviewReplacementBodySchema>;

/** What a planned restore of one built-in entry changes in the captured content, by controlled field. */
export const localPreviewRestoreChangesSchema = z.object({
  target: graphReplacementTargetSchema.shape.target,
  changes: z.array(z.object({
    fieldId: packageContentFieldIdSchema,
    before: z.string(),
    after: z.string(),
  })).readonly(),
});
export type LocalPreviewRestoreChanges = z.infer<typeof localPreviewRestoreChangesSchema>;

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
  originals?: Pick<LocalPreviewReplacementPreview, 'restorable' | 'restores'> | null;
  readOnly: boolean;
}>;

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
    actual: (id: string) => state.actual?.core?.id === id ? state.actual.core : owners.actualPackages.get(id),
    proposed: (id: string) => state.core?.id === id ? state.core : owners.proposedPackages.get(id),
    dependencyTargets,
    replacements: new Map((graph.replacements ?? []).map(item => [localPreviewReplacementTargetKey(item.target), item])),
    registry: input.registryIndex && pinnedRegistryLookupV1(input.registryIndex.current),
  };
}

type InteractionIndex = ReturnType<typeof indexInteraction>;

function coreEntryTitle(
  registry: InteractionIndex['registry'],
  version: string | null,
  entryId: string,
): string | null {
  const manifest = version === null ? undefined : registry?.manifest(version);
  const entry = manifest && registry?.entry(manifest, entryId);
  if (!entry) return null;
  if (entry.kind === 'regex' && entry.tavernRegex !== undefined) return entry.tavernRegex.scriptName || null;
  return entry.provenance === 'source-backed' ? entry.sourceBinding.sourceName || null : null;
}

function coreContentStatus(
  entry: LocalPreviewActualEntryV1 | undefined,
): LocalPreviewInteractionEntryV1['content']['installedStatus'] {
  if (!entry) return 'not-applicable';
  if (entry.bindingStatus === 'exact') return 'exact';
  if (entry.bindingStatus === 'modified') return 'modified';
  return 'unverified';
}

/**
 * A built-in entry keeps its captured content unless the proposal writes it:
 * a planned restore, or patches whose expected content changes, write the
 * expected content in place.
 */
function coreNextContentStatus(
  installedStatus: LocalPreviewInteractionEntryV1['content']['installedStatus'],
  proposedEntry: LocalPreviewProposedEntryV1 | undefined,
  replacement: LocalPreviewReplacementTargetViewModel | undefined,
  restoring: boolean,
): LocalPreviewInteractionEntryV1['content']['nextStatus'] {
  if (!proposedEntry) return 'not-applicable';
  if (installedStatus === 'not-applicable') return 'exact';
  if (restoring || replacement?.restorePending || (replacement !== undefined && replacement.change !== 'preserved')) {
    return 'exact';
  }
  return installedStatus;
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

type GraphNode = LocalPreviewGraphViewModelV1['nodes'][number];

function ownerEntries(
  input: InteractionIndex,
  node: Pick<GraphNode, 'kind' | 'ownerId'>,
): Readonly<{
  actual: readonly LocalPreviewActualEntryV1[];
  proposed: readonly LocalPreviewProposedEntryV1[];
}> {
  return {
    actual: input.actual(node.ownerId)?.entries ?? [],
    proposed: input.proposed(node.ownerId)?.entries ?? [],
  };
}

function nodeEntries(
  input: InteractionIndex,
  node: GraphNode,
): readonly LocalPreviewInteractionEntryV1[] {
  const owned = ownerEntries(input, node);
  const actualEntries = new Map(owned.actual.map((entry) => (
    [entry.entryId, entry] as const
  )));
  const proposedEntries = new Map(owned.proposed.map((entry) => (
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
  ])].sort(compareUtf16CodeUnits);
  // Prefer the current version inventory's title; use the proposed inventory only when no current version exists.
  const titleByEntryId = new Map<string, string>();
  if (node.kind === 'core') {
    for (const entryId of entryIds) {
      const title = coreEntryTitle(input.registry, proposedVersion ?? actualVersion, entryId);
      if (title !== null) titleByEntryId.set(entryId, title);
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
    const target = localPreviewEntryTarget(input.state.actual?.core, node.ownerId, entryId);
    const targetKey = localPreviewReplacementTargetKey(target);
    const replacement = input.replacements.get(targetKey);
    const originalRestore = node.kind === 'core' && !input.readOnly && input.originals?.restorable.has(targetKey)
      ? { target: { packageId: target.packageId, entryId: target.entryId }, pending: input.originals.restores.has(targetKey) }
      : null;
    const releaseEntry = release?.document.entries[entryId];
    // A replacement names no physical entry of its own release.
    const releaseTitle = releaseEntry === undefined || isWorkshopReplacementEntry(releaseEntry)
      ? undefined
      : workshopEntryLabel(releaseEntry);
    const missing = node.kind === 'package'
      && actual?.enabled === null
      && actual.bindingStatus === 'recognized'
      && actual.defaultEnabled !== null
      && actual.diagnostics.length === 0;
    const restoringMissing = missing && proposed?.source === 'release-default';
    const installedStatus = missing ? 'missing' : node.kind === 'core'
      ? coreContentStatus(actual)
      : content
        ? publicContentStatus(content.actualContentStatus)
        : packageFallbackContentStatus(node.availability.actual);
    const nextStatus = restoringMissing ? 'exact' : missing ? 'missing' : node.kind === 'core'
      ? coreNextContentStatus(installedStatus, proposed, replacement, originalRestore?.pending === true)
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
    const canRestoreOriginal = !input.readOnly && !missing && detailAvailable && content.canRestoreOriginal;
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
        && !missing
        && content !== undefined
        && (content.canRestoreOriginal || content.contentChangedFromActual),
      editable,
      canResetSwitchDefault: editable
        && nextEnabled !== defaultEnabled,
      content: {
        installedStatus,
        nextStatus,
        changedFromInstalled: restoringMissing || (node.kind === 'core'
          ? installedStatus !== nextStatus || replacement?.restorePending === true
            || (replacement !== undefined && replacement.change !== 'preserved')
          : content?.contentChangedFromActual ?? false),
        detailAvailable,
        canRestoreOriginal,
      },
      originalRestore,
      replacement: replacement === undefined ? null : {
        target: replacement.target,
        status: replacement.status,
        change: replacement.change,
        providerCount: replacement.declarations.length,
        providers: replacement.declarations
          .slice(0, LOCAL_PREVIEW_INTERACTION_REPLACEMENT_LIST_LIMIT_V1)
          .map(({ label, version }) => ({ label, version })),
        pointers: [...new Set([
          ...replacement.conflicts.map(({ pointer }) => pointer),
          ...replacement.changes.map(({ pointer }) => pointer),
        ])].slice(0, LOCAL_PREVIEW_INTERACTION_REPLACEMENT_LIST_LIMIT_V1),
        conflicting: replacement.conflicts.length > 0,
        conflictLine: replacement.conflicts[0]?.line,
        baseVersion: replacement.conflicts[0]?.baseVersion ?? replacement.invalidPatches[0]?.baseVersion,
        rebasedFrom: replacement.rebasedFrom,
        failure: replacement.invalidPatches[0]?.reason,
        observation: replacement.observation,
        restorePending: replacement.restorePending,
        canRestore: replacement.canRestore,
      },
    };
  }));
}

function nodeEntryGroups(
  input: LocalPreviewInteractionProjectionInputV1,
  node: GraphNode,
): LocalPreviewInteractionNodeV1['entryGroups'] {
  if (node.kind !== 'core') return Object.freeze([]);
  const groups = input.state.actual?.core?.entryGroups ?? [];
  return Object.freeze(groups.flatMap((group) => {
    const members = localPreviewEntryGroupMembersV1(input.state, group.id);
    if (members === null) return [];
    const summary = summarizeCardEntryGroup(members);
    const can = (action: 'enable-all' | 'disable-all' | 'restore-defaults') => (
      !input.readOnly
      && node.membership.proposed
      && planCardEntryGroupSwitches(action, members).length > 0
    );
    return [{
      id: group.id,
      displayName: group.displayName,
      description: group.description,
      memberEntryIds: Object.freeze([...group.memberEntryIds]),
      enabledCount: summary.enabledCount,
      totalCount: summary.totalCount,
      unavailableEntryIds: Object.freeze([...summary.unavailableEntryIds]),
      canEnableAll: can('enable-all'),
      canDisableAll: can('disable-all'),
      canRestoreDefaults: can('restore-defaults'),
    }];
  }));
}

function nodePatches(
  input: LocalPreviewInteractionProjectionInputV1,
  node: GraphNode,
): LocalPreviewInteractionNodeV1['patches'] {
  if (node.kind !== 'package') return Object.freeze([]);
  return Object.freeze((input.graph.replacements ?? []).flatMap((replacement) => (
    replacement.declarations
      .filter(({ packageId }) => packageId === node.ownerId)
      .map((declaration) => ({
        entryId: declaration.entryId,
        version: declaration.version,
        target: replacement.target,
        targetLabel: replacement.ownerLabel,
        status: replacement.status,
        change: replacement.change,
        providerCount: replacement.declarations.length,
      }))
  )));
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
  if (statuses.includes('exact')) return 'exact';
  return 'not-applicable';
}

function nodeNotice(
  input: InteractionIndex,
  graphNode: GraphNode,
): LocalPreviewInteractionNodeV1['notice'] {
  if (graphNode.kind !== 'package') return null;
  const proposed = input.proposed(graphNode.ownerId);
  const unusedAutomaticPackage = graphNode.membership.proposed
    && proposed?.kind === 'package'
    && isAutomaticDependency(proposed)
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
  graphNode: GraphNode,
): LocalPreviewInteractionNodeV1 {
  const entries = nodeEntries(input, graphNode);
  const proposedEntries = ownerEntries(input, graphNode).proposed;
  const editableEntries = proposedEntries.length > 0
    && proposedEntries.every((entry) => (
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
      && !isBuiltinDlc(graphNode.ownerId)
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
    entryGroups: nodeEntryGroups(input, graphNode),
    patches: nodePatches(input, graphNode),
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
