import type { LocalPreviewActualStateV1 } from '@daoyuan/previewer/domain/actual-state';
import {
  projectLocalPreviewPackageContentInventoryV1,
  type LocalPreviewPackageContentInventoryV1,
  type LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import type { LocalPreviewProposalStateV1 } from '@daoyuan/previewer/domain/proposal';
import type { LocalPreviewReplacementPreview } from '@daoyuan/previewer/domain/replacements';
import {
  createEmptyLocalPreviewProjectionV1,
  createLocalPreviewEffectiveProposalStateV1,
  createLocalPreviewInteractionReader,
  createLocalPreviewProjectionV1,
  localPreviewProjectionSchemaV1,
  type LocalPreviewInteractionNodeV1,
  type LocalPreviewProjectionV1,
} from '@daoyuan/previewer/view-model';

import {
  createWorkshopPreviewWorkerViewState,
  type WorkshopPreviewPackageIntentDirection,
  type WorkshopPreviewWorkerViewState,
} from './protocol';
import { preflightTavernApplyPlan, type WorkshopTavernApplyState } from './runtime-tavern-apply';
import type { WorkshopPreviewPackageIntent } from './runtime-package-intents';

/** The Worker state a projection reads, at projection time. */
export type WorkshopPreviewProjectionState = WorkshopTavernApplyState & Readonly<{
  replacements: LocalPreviewReplacementPreview | null;
  actualState: LocalPreviewActualStateV1 | null;
  packageIntents: ReadonlyMap<string, WorkshopPreviewPackageIntent>;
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
    actual: state.actualState,
    proposalState: state.proposalState,
    closure: state.evidenceClosure,
    packageContent,
    packageIntents: state.packageIntents,
    sessionRevision: Math.max(0, state.latestRevision),
    checking: false,
    readOnly: state.readOnly,
    replacements: state.replacements,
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

/** The runtime's first stable projection, built by the projection schema. */
export function createEmptyWorkshopPreviewStableProjection(
  reason?: Parameters<typeof createEmptyLocalPreviewProjectionV1>[0],
): LocalPreviewProjectionV1 {
  return localPreviewProjectionSchemaV1.parse(
    createEmptyLocalPreviewProjectionV1(reason),
  );
}

type WorkshopPreviewProjectionInput = ReturnType<typeof createProjectionInput>;

/** Identities of every Worker value a projection reads, map entries included. */
function projectionSource(state: WorkshopPreviewProjectionState): readonly unknown[] {
  const source: unknown[] = [
    state.registry,
    state.snapshot,
    state.actualState,
    state.proposalState,
    state.evidenceClosure,
    state.latestRevision,
    state.readOnly,
    state.replacements,
    state.replacementPlan,
    state.recognition,
    state.binding,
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
      readOnly: state.readOnly,
    });
    return this.#readNode(kind, ownerId);
  }
}

/**
 * Projects the view state the Worker reports. A checking state reuses the
 * last stable projection; the runtime keeps every other one as the next.
 */
export function createWorkshopPreviewViewState(
  state: WorkshopPreviewProjectionState & Readonly<{
    registryAttempted: boolean;
    baseline: number;
    undoDepth: number;
    lastStableProjection: LocalPreviewProjectionV1;
  }>,
  projections: WorkshopPreviewProjectionMemo,
  checking: boolean,
  packageIntentDirection: WorkshopPreviewPackageIntentDirection | null,
): WorkshopPreviewWorkerViewState {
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
      };

  const projection = checking
    ? state.lastStableProjection
    : projections.projection(state);
  const projectionVerdict = projection.graph.verdict;
  const analysis = state.readOnly
    ? {
        status: 'no-verdict' as const,
        verdict: null,
        reason: 'snapshot-expired' as const,
      }
    : checking
      ? { status: 'checking' as const, verdict: null, reason: 'checking' as const }
    : state.registry === null
      ? {
          status: 'no-verdict' as const,
          verdict: null,
          reason: state.registryAttempted || state.snapshot !== null
            ? 'check-incomplete' as const
            : 'initializing' as const,
        }
      : projectionVerdict;
  // Both projections come out of the projection schema (the runtime keeps a
  // schema-built empty projection as the first stable one).
  return createWorkshopPreviewWorkerViewState({
    analysis,
    readOnly: state.readOnly,
    card,
    baseline: state.baseline,
    undoDepth: state.undoDepth,
    packageIntentDirection,
  }, projection);
}
