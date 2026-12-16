import type { LocalPreviewActualStateV1 } from '@daoyuan/previewer/domain/actual-state';
import type { LocalCardManifestBindingV1 } from '@daoyuan/previewer/domain/card-manifest-binding';
import type { LocalSnapshotV1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  projectLocalPreviewPackageContentInventoryV1,
  type LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import type { LocalPreviewProposalStateV1 } from '@daoyuan/previewer/domain/proposal';
import type { HydratedReleaseDocumentClosureV1 } from '@daoyuan/previewer/domain/release-document-closure';
import type { LocalPreviewReplacementPreview } from '@daoyuan/previewer/domain/replacements';
import {
  createEmptyLocalPreviewProjectionV1,
  createLocalPreviewEffectiveProposalStateV1,
  createLocalPreviewInteractionNodeV1,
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
import type { WorkshopPreviewPackageIntent } from './runtime-package-intents';
import type { WorkshopPreviewRegistryState } from './runtime-registry';

/** The Worker state a projection reads, at projection time. */
export type WorkshopPreviewProjectionState = Readonly<{
  registry: WorkshopPreviewRegistryState | null;
  snapshot: LocalSnapshotV1 | null;
  actualState: LocalPreviewActualStateV1 | null;
  proposalState: LocalPreviewProposalStateV1 | null;
  evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentStateV1>;
  packageIntents: ReadonlyMap<string, WorkshopPreviewPackageIntent>;
  latestRevision: number;
  readOnly: boolean;
  /** In-place replacements of the installed and proposed configurations. */
  replacements: LocalPreviewReplacementPreview | null;
  preflightTavernApplyPlan: NonNullable<Parameters<typeof createLocalPreviewProjectionV1>[0]['preflightTavernApplyPlan']>;
  /** The other Worker values the Tavern apply preflight reads. */
  preflightSource: readonly unknown[];
}>;

function createProjectionInput(state: WorkshopPreviewProjectionState) {
  const packageContent = new Map(
    [...state.packageContent].map(([key, content]) => (
      [key, projectLocalPreviewPackageContentInventoryV1(content)] as const
    )),
  );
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
    preflightTavernApplyPlan: () => state.preflightTavernApplyPlan(),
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
    ...state.preflightSource,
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
  #projected: Readonly<{
    input: WorkshopPreviewProjectionInput;
    projection: LocalPreviewProjectionV1;
  }> | null = null;
  #effectiveState: LocalPreviewProposalStateV1 | null = null;

  #project(state: WorkshopPreviewProjectionState) {
    const source = projectionSource(state);
    if (this.#projected !== null && sameSource(this.#source, source)) {
      return this.#projected;
    }
    const input = createProjectionInput(state);
    const projected = Object.freeze({
      input,
      projection: createLocalPreviewProjectionV1(input),
    });
    this.#source = source;
    this.#projected = projected;
    this.#effectiveState = null;
    return projected;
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
    const { input, projection } = this.#project(state);
    this.#effectiveState ??= createLocalPreviewEffectiveProposalStateV1(input);
    return createLocalPreviewInteractionNodeV1({
      state: this.#effectiveState,
      graph: projection.graph,
      packageContent: input.packageContent,
      closure: input.closure,
      registryIndex: input.registryIndex,
      readOnly: state.readOnly,
    }, kind, ownerId);
  }
}

/**
 * Projects the view state the Worker reports. A checking state reuses the
 * last stable projection; the runtime keeps every other one as the next.
 */
export function createWorkshopPreviewViewState(
  state: WorkshopPreviewProjectionState & Readonly<{
    binding: LocalCardManifestBindingV1 | null;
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
