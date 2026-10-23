import type { LocalPreviewActualStateV1 } from '@/modules/local-preview/domain/actual-state';
import type { LocalCardManifestBindingV1 } from '@/modules/local-preview/domain/card-manifest-binding';
import type { LocalSnapshotV1 } from '@/modules/local-preview/domain/local-snapshot';
import {
  projectLocalPreviewPackageContentInventoryV1,
  type LocalPreviewPackageContentStateV1,
} from '@/modules/local-preview/domain/package-release-content';
import type { LocalPreviewProposalStateV1 } from '@/modules/local-preview/domain/proposal';
import type { HydratedReleaseDocumentClosureV1 } from '@/modules/local-preview/domain/release-document-closure';
import type { LocalPreviewTavernApplyRejectionV1 } from '@/modules/local-preview/domain/tavern-apply-rejection';
import {
  createLocalPreviewEffectiveProposalStateV1,
  createLocalPreviewInteractionProjectionV1,
  createLocalPreviewProjectionV1,
  type LocalPreviewInteractionProjectionV1,
  type LocalPreviewProjectionV1,
} from '@/modules/local-preview/view-model';

import {
  workshopPreviewWorkerCurrentViewStateSchema,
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
  preflightTavernApplySource(): LocalPreviewTavernApplyRejectionV1 | null;
  preflightTavernApplyPlan(): LocalPreviewTavernApplyRejectionV1 | null;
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
    tavernInstallationPackageIds: state.snapshot?.format
      === 'workshop-tavern-snapshot'
      ? Object.freeze(state.snapshot.tavern?.installation?.packages.map(
          ({ packageId }) => packageId,
        ) ?? [])
      : null,
    tavernSourcePlanRejection: state.preflightTavernApplySource(),
    preflightTavernApplyPlan: () => state.preflightTavernApplyPlan(),
    missingActualReason: state.snapshot !== null && state.registry === null
      ? 'network-incomplete'
      : 'pending-card-context',
  } as const;
}

export function createWorkshopPreviewProjection(
  state: WorkshopPreviewProjectionState,
): LocalPreviewProjectionV1 {
  return createLocalPreviewProjectionV1(createProjectionInput(state));
}

export function createWorkshopPreviewInteractionProjection(
  state: WorkshopPreviewProjectionState,
): LocalPreviewInteractionProjectionV1 {
  const input = createProjectionInput(state);
  const projection = createLocalPreviewProjectionV1(input);
  return createLocalPreviewInteractionProjectionV1({
    state: createLocalPreviewEffectiveProposalStateV1(input),
    graph: projection.graph,
    packageContent: input.packageContent,
    closure: input.closure,
    registryIndex: input.registryIndex,
    readOnly: state.readOnly,
  });
}

/**
 * Projects the view state the Worker reports. A checking state reuses the
 * last stable projection; the runtime keeps every other one as the next.
 */
export function createWorkshopPreviewViewState(
  state: WorkshopPreviewProjectionState & Readonly<{
    binding: LocalCardManifestBindingV1 | null;
    registryAttempted: boolean;
    undoDepth: number;
    lastStableProjection: LocalPreviewProjectionV1;
  }>,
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
    : createWorkshopPreviewProjection(state);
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
  return workshopPreviewWorkerCurrentViewStateSchema.parse({
    analysis,
    readOnly: state.readOnly,
    card,
    undoDepth: state.undoDepth,
    packageIntentDirection,
    projection,
  });
}
