import { declaresInjection, injectionForCard, injectionId } from '@daoyuan/content/workshop-identity';
import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import { injectionReplacements } from '@daoyuan/card-data/character-pool-dlc';
import { cardBundles } from '@daoyuan/card-data/bundles';
import { proposedDirectoryChanged } from '@daoyuan/previewer/domain/character-pool';
import {
  projectLocalPreviewPackageContentInventoryV1,
  type LocalPreviewPackageContentInventoryV1,
  type LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import { capturedDirectoryInjection } from '@daoyuan/previewer/domain/directory-injection';
import type { LocalPreviewProposalStateV1 } from '@daoyuan/previewer/domain/proposal';
import {
  createLocalPreviewInteractionReader,
  type LocalPreviewInteractionNodeV1,
  type LocalPreviewProjectionV1,
} from '@daoyuan/previewer/view-model';
import {
  createLocalPreviewEffectiveProposalStateV1,
  createLocalPreviewProjectionV1,
} from '@daoyuan/previewer/view-model/projection';

import {
  workshopPreviewWorkerViewStateHeaderSchema,
  type WorkshopPreviewWorkerViewState,
  type WorkshopPreviewWorkerViewStateHeader,
} from './protocol';
import type { ProposalOutcome } from './runtime-proposal';
import { preflightTavernApplyPlan, type WorkshopTavernApplyState } from './runtime-tavern-apply';
import type { ActivePackageIntent } from '@daoyuan/previewer/domain/package-intent';

/** The Worker state a projection reads, at projection time. */
export type WorkshopPreviewProjectionState = WorkshopTavernApplyState & Readonly<{
  packageIntents: ReadonlyMap<string, ActivePackageIntent>;
  originalsUnavailable: NonNullable<WorkshopPreviewWorkerViewState['card']>['originalsUnavailable'];
}>;

// Unchanged immutable workspaces share their bounded inventory across projections and undo.
const inventories = new WeakMap<LocalPreviewPackageContentStateV1, LocalPreviewPackageContentInventoryV1>();

function createProjectionInput(state: WorkshopPreviewProjectionState) {
  const packageContent = new Map<string, LocalPreviewPackageContentInventoryV1>();
  for (const [key, content] of state.packageContent) {
    let inventory = inventories.get(content);
    if (!inventory) {
      inventory = projectLocalPreviewPackageContentInventoryV1(content);
      inventories.set(content, inventory);
    }
    packageContent.set(key, inventory);
  }
  return {
    registryIndex: state.registry?.index ?? null,
    actual: state.proposalState?.actual ?? null,
    proposalState: state.proposalState,
    closure: state.evidenceClosure,
    packageContent,
    packageIntents: state.packageIntents,
    checking: false,
    readOnly: state.readOnly,
    replacements: state.replacements,
    injection: capturedInjection(state),
    originalsUnavailable: state.originalsUnavailable !== undefined,
    tavernInstallationPackageIds: state.snapshot?.format
      === 'workshop-tavern-snapshot'
      ? Object.freeze(state.snapshot.tavern?.installation?.packages.map(
          ({ packageId }) => packageId,
        ) ?? [])
      : null,
    missingActualReason: state.snapshot !== null && state.registry === null
      ? 'network-incomplete'
      : 'pending-card-context',
  } as const;
}

type WorkshopPreviewProjectionInput = ReturnType<typeof createProjectionInput>;

/** Identities of every Worker value a projection reads, map entries included. */
function projectionSource(state: WorkshopPreviewProjectionState): readonly unknown[] {
  const source: unknown[] = [
    state.registry,
    state.snapshot,
    state.proposalState,
    state.evidenceClosure,
    state.readOnly,
    state.replacements,
    state.recognition,
    state.binding,
    state.originalsUnavailable,
  ];
  for (const map of [state.packageContent, state.packageIntents]) {
    source.push(map.size);
    for (const [key, value] of map) source.push(key, value);
  }
  return source;
}

function sameSource(left: readonly unknown[], right: readonly unknown[]): boolean {
  return left.length === right.length
    && left.every((value, index) => Object.is(value, right[index]));
}

/**
 * Remembers the last projection with the identities of every Worker value it
 * read. Those values are immutable and replaced on change (the maps hold
 * frozen values that are replaced too), so equal identities mean an equal
 * projection, and a selected-detail request reuses the one the view built.
 */
export class WorkshopPreviewProjectionMemo {
  #source: readonly unknown[] = [];
  #readNode: ReturnType<typeof createLocalPreviewInteractionReader> | null = null;
  #projected: Readonly<{
    input: WorkshopPreviewProjectionInput;
    projection: LocalPreviewProjectionV1;
    effectiveState: LocalPreviewProposalStateV1;
    draft: ReturnType<typeof preflightTavernApplyPlan>['draft'];
  }> | null = null;

  #project(state: WorkshopPreviewProjectionState) {
    const source = projectionSource(state);
    if (this.#projected !== null && sameSource(this.#source, source)) {
      return this.#projected;
    }
    const input = createProjectionInput(state);
    const effective = createLocalPreviewEffectiveProposalStateV1(input);
    let draft: ReturnType<typeof preflightTavernApplyPlan>['draft'] = null;
    const projection = createLocalPreviewProjectionV1({
      ...input,
      preflightTavernApplyPlan(capability) {
        const result = preflightTavernApplyPlan(state, capability);
        draft = result.draft;
        return result.rejection;
      },
    }, effective);
    const projected = { input, projection, effectiveState: effective.state, draft };
    this.#readNode = null;
    this.#source = source;
    this.#projected = projected;
    return projected;
  }

  clear(): void {
    this.#readNode = null;
    this.#source = [];
    this.#projected = null;
  }

  draft(state: WorkshopPreviewProjectionState) {
    return this.#project(state).draft;
  }

  projection(state: WorkshopPreviewProjectionState): LocalPreviewProjectionV1 {
    return this.#project(state).projection;
  }

  /** The interaction data of one graph node, as the whole interaction projection would build it. */
  interactionNode(
    state: WorkshopPreviewProjectionState,
    kind: LocalPreviewInteractionNodeV1['kind'],
    ownerId: string,
  ): LocalPreviewInteractionNodeV1 | null {
    const { input, projection, effectiveState } = this.#project(state);
    this.#readNode ??= createLocalPreviewInteractionReader({
      state: effectiveState,
      graph: projection.graph,
      packageContent: input.packageContent,
      closure: input.closure,
      registryIndex: input.registryIndex,
      originals: input.replacements,
      readOnly: state.readOnly,
    });
    return this.#readNode(kind, ownerId);
  }
}

function bundleControls({ binding, proposalState, replacements }: WorkshopPreviewProjectionState) {
  if (binding?.status !== 'exact' || !proposalState?.core) return undefined;
  const pool = injectionForCard(binding.coreVersion);
  // Workshop Injection has no card-given name: the UI names it from its catalog.
  const releases = [...cardBundles(binding.coreVersion), ...(pool ? [{
    packageId: pool.packageId, displayName: null, memberEntryIds: injectionReplacements(pool.version).map(item => item.entryId),
  }] : [])];
  if (!releases.length) return undefined;
  const { core } = proposalState;
  const proposed = workshopEntriesById(core.entries);
  const definitions = workshopEntriesById(binding.manifest.entries);
  return {
    directoryChanged: proposedDirectoryChanged(core, definitions, replacements?.proposed ?? null),
    bundles: releases.map(({ packageId, displayName, memberEntryIds }) => ({
      packageId, displayName, installed: core.installedBuiltinDlcs?.includes(packageId) ?? false,
      entries: memberEntryIds.flatMap(entryId => {
        const definition = definitions.get(entryId);
        if (!definition) return [];
        const entry = proposed.get(entryId);
        return [{
          entryId, name: definition.sourceBinding.sourceName, enabled: entry?.enabled ?? null, editable: entry?.editable ?? false,
        }];
      }),
    })),
  };
}

type WorkerInjection = NonNullable<NonNullable<WorkshopPreviewWorkerViewState['card']>['injection']>;

/** What chat does with the captured books now, and the verified resets the plan does not restore yet. */
function capturedInjection(
  { binding, snapshot, replacements }: WorkshopPreviewProjectionState,
): Pick<WorkerInjection, 'live' | 'resets'> {
  const resets: WorkerInjection['resets'] = [];
  if (replacements?.resets.size && binding?.status === 'exact') {
    const definitions = workshopEntriesById(binding.manifest.entries);
    for (const [key, target] of replacements.resets) {
      if (!replacements.restores.has(key)) resets.push({ target, title: definitions.get(target.entryId)!.sourceBinding.sourceName });
    }
  }
  return { live: capturedDirectoryInjection(binding, snapshot), resets };
}

/** The captured injection beside what saving the current plan changes about it. */
function injectionState(state: WorkshopPreviewProjectionState, savable: boolean): WorkerInjection | undefined {
  const { binding, snapshot, proposalState, replacements } = state;
  const { live, resets } = capturedInjection(state);
  const pending: WorkerInjection['pending'] = [];
  if (savable && binding?.status === 'exact' && proposalState?.core?.installedBuiltinDlcs?.includes(injectionId)) {
    const recorded = snapshot?.tavern?.installation?.replacements.find(({ declarations }) => declaresInjection(declarations));
    if (recorded && recorded.ownerVersion !== binding.coreVersion) {
      pending.push({ kind: 'sync', from: recorded.ownerVersion, to: binding.coreVersion });
    } else if (live?.recovery === 'record') pending.push({ kind: 'record' });
  }
  if (replacements) {
    const { restores, proposed } = replacements;
    // Restores are visible even when another entry still blocks saving. Legacy cards
    // can have verified resets without an effective injection check.
    let entries = 0;
    for (const key of restores) {
      if (replacements.resets.has(key) || proposed?.injectionReads?.includes(key)) entries++;
    }
    if (entries) pending.push({ kind: 'restore', entries });
  }
  return live || pending.length || resets.length ? { live, pending, resets } : undefined;
}

type WorkshopPreviewViewSource = WorkshopPreviewProjectionState & Readonly<{
  registryAttempted: boolean;
  baseline: number;
  undoDepth: number;
}>;
type WorkshopPreviewViewOutcome = Pick<ProposalOutcome, 'packageIntentDirection' | 'skippedIntents'> | null;

/** Everything a view state says around its projection. A check that has not finished has none yet. */
export function createWorkshopPreviewViewStateHeader(
  state: WorkshopPreviewViewSource,
  projection: LocalPreviewProjectionV1 | null = null,
  outcome: WorkshopPreviewViewOutcome = null,
): WorkshopPreviewWorkerViewStateHeader {
  const card: WorkshopPreviewWorkerViewState['card'] = state.snapshot === null
    ? null
    : state.binding === null
      ? {
        status: 'generic',
        coreVersion: null,
      }
      : {
        status: state.binding.status,
        coreVersion: state.binding.coreVersion,
        injection: injectionState(state, projection?.capabilities.tavernApply?.mode === 'source-target'),
        bundleControls: bundleControls(state),
        originalsUnavailable: state.originalsUnavailable,
      };

  const analysis = state.readOnly
    ? {
        status: 'no-verdict' as const,
        verdict: null,
        reason: 'snapshot-expired' as const,
      }
    : projection === null
      ? { status: 'checking' as const, verdict: null, reason: 'checking' as const }
    : state.registry === null
      ? {
          status: 'no-verdict' as const,
          verdict: null,
          reason: state.registryAttempted || state.snapshot !== null
            ? 'check-incomplete' as const
            : 'initializing' as const,
        }
      : projection.graph.verdict;
  return workshopPreviewWorkerViewStateHeaderSchema.parse({
    analysis,
    readOnly: state.readOnly,
    card,
    baseline: state.baseline,
    undoDepth: state.undoDepth,
    poolPlan: state.proposalState?.poolPlan,
    poolFallback: state.proposalState?.poolFallback,
    packageIntentDirection: outcome?.packageIntentDirection ?? null,
    skippedIntents: outcome?.skippedIntents,
  });
}

/** Projects the view state the Worker reports. */
export function createWorkshopPreviewViewState(
  state: WorkshopPreviewViewSource,
  projections: WorkshopPreviewProjectionMemo,
  outcome: WorkshopPreviewViewOutcome,
): WorkshopPreviewWorkerViewState {
  const projection = projections.projection(state);
  return { ...createWorkshopPreviewViewStateHeader(state, projection, outcome), projection };
}
