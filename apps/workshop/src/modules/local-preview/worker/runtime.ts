import { decodeWorkshopTavernSnapshotBytes } from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import {
  createLocalPreviewActualStateV1,
  type LocalPreviewActualStateV1,
} from '@/modules/local-preview/domain/actual-state';
import {
  bindLocalSnapshotToCardManifest,
  prepareLocalCardManifestCatalogV1,
  type LocalCardManifestBindingV1,
  type PreparedLocalCardManifestCatalogV1,
} from '@/modules/local-preview/domain/card-manifest-binding';
import {
  LocalSnapshotDecodeError,
  isLocalSnapshotDecodeError,
  workshopPreviewFailureStageCodes,
  type WorkshopPreviewImportStage,
} from '@/modules/local-preview/domain/errors';
import {
  recognizeInstalledPackageReleases,
  type InstalledPackageRecognitionV1,
} from '@/modules/local-preview/domain/installed-package-recognition';
import {
  decodeLocalSnapshotBytes,
  type LocalSnapshotV1,
} from '@/modules/local-preview/domain/local-snapshot';
import {
  applyLocalPreviewPackageContentOperationV1,
  createLocalPreviewPackageContentStateV1,
  localPreviewPackageContentKeyV1,
  projectLocalPreviewPackageContentInventoryV1,
  synchronizeLocalPreviewPackageContentSwitchesV1,
  LocalPreviewPackageContentInvariantError,
  type LocalPreviewPackageContentOperationV1,
  type LocalPreviewPackageContentStateV1,
} from '@/modules/local-preview/domain/package-release-content';
import {
  applyLocalPreviewDirectSwitchActionV1,
  commitPreparedLocalPreviewProposalActionV1,
  createLocalPreviewProposalStateV1,
  discardLastLocalPreviewProposalUndoFrameV1,
  hydrateLocalPreviewActualStateV1,
  localPreviewProposalVisibleStateEqualV1,
  LocalPreviewProposalInvariantError,
  prepareLocalPreviewProposalActionV1,
  selectLocalPreviewActualStateV1,
  undoLocalPreviewProposalActionV1,
  type LocalPreviewDirectSwitchActionV1,
  type LocalPreviewProposalActionV1,
  type LocalPreviewReleaseDefaultsResultV1,
  type LocalPreviewProposalStateV1,
  type LocalPreviewResolvedPackageSelectionV1,
  type PreparedLocalPreviewProposalActionV1,
} from '@/modules/local-preview/domain/proposal';
import {
  composeHydratedReleaseDocumentEvidenceV1,
  hydrateExactReleaseDocumentClosureV1,
  hydratedReleaseDocumentClosuresEquivalentV1,
  ReleaseDocumentClosureHydrationError,
  type HydratedReleaseDocumentClosureV1,
} from '@/modules/local-preview/domain/release-document-closure';
import {
  createLocalPreviewResolverV1,
  type LocalPreviewResolverV1,
} from '@/modules/local-preview/domain/resolver/adapter';
import {
  LocalPreviewSolverFailureError,
  type LocalPreviewSolverKernelV1,
} from '@/modules/local-preview/domain/resolver/kernel';
import {
  createLocalSnapshotFromVerifiedWorkshopTavern,
} from '@/modules/local-preview/domain/tavern-local-snapshot';
import type {
  VerifiedPinnedRegistryIndexV1,
} from '@/modules/local-preview/domain/pinned-registry';
import type {
  LocalPreviewTavernApplyRejectionV1,
} from '@/modules/local-preview/domain/tavern-apply-rejection';
import {
  RegistrySnapshotFreshnessError,
  type RegistrySnapshotDescriptorWireV1,
} from '@/modules/registry/domain';
import {
  createEmptyLocalPreviewProjectionV1,
  createLocalPreviewEffectiveProposalStateV1,
  createLocalPreviewInteractionProjectionV1,
  createLocalPreviewProjectionV1,
  type LocalPreviewInteractionProjectionV1,
  type LocalPreviewProjectionV1,
} from '@/modules/local-preview/view-model';
import {
  reportCaughtWorkshopBrowserFailure,
} from '@/platform/observability';

import {
  decodeWorkshopLocalPreviewDetailRequest,
  encodeWorkshopLocalPreviewDetailResponse,
  type WorkshopLocalPreviewDetailRequest,
  type WorkshopLocalPreviewDetailResponse,
} from './detail-protocol';
import {
  decodeWorkshopPreviewWorkerRequest,
  mapLocalSnapshotDecodeErrorToWorkerFailure,
  encodeWorkshopPreviewWorkerResponse,
  workshopPreviewWorkerCurrentViewStateSchema,
  type WorkshopPreviewPackageIntentDirection,
  type WorkshopPreviewWorkerFailure,
  type WorkshopPreviewWorkerRequest,
  type WorkshopPreviewWorkerResponse,
  type WorkshopPreviewWorkerViewState,
} from './protocol';
import {
  createWorkshopPreviewWorkerActionCheckpoint,
  restoreWorkshopPreviewWorkerCheckpointCollections,
  type WorkshopPreviewProposalUndo,
  type WorkshopPreviewWorkerActionCheckpoint,
  type WorkshopPreviewWorkerUndo,
} from './runtime-action-checkpoint';
import {
  copyWorkshopPreviewPackageIntent,
  WorkshopPreviewPackageIntentCoordinator,
  type WorkshopPreviewPackageIntent,
} from './runtime-package-intents';
import {
  profileViolationForError,
  respondToLocalPreviewDetailRequest,
} from './runtime-detail';
import { respondToTavernApplyRequest } from './runtime-tavern-apply';
import {
  createWorkshopTavernApplyPlanDraft,
  preflightWorkshopTavernApplySourceV1,
  workshopTavernApplyPlanRejectionV1,
  WorkshopTavernApplyPlanFailure,
  type WorkshopTavernApplySourceInputV1,
} from './tavern-apply-plan';
import {
  workshopTavernApplyWorkerRequestCodec,
  workshopTavernApplyWorkerResponseCodec,
  type WorkshopTavernApplyWorkerRequestV1,
  type WorkshopTavernApplyWorkerResponseV2,
} from './tavern-apply-protocol';

type RegistryState = Readonly<{
  descriptor: RegistrySnapshotDescriptorWireV1;
  index: VerifiedPinnedRegistryIndexV1;
  cardManifestCatalog: PreparedLocalCardManifestCatalogV1;
}>;

type PendingReleaseDocumentResource = Readonly<{
  packageId: string;
  version: string;
  url: string;
  byteLength: number;
}>;

type PendingProposalCommit = Readonly<{
  prepared: PreparedLocalPreviewProposalActionV1;
  mutation: Readonly<{
    kind: 'intent';
    packageId: string;
    intent: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'set-package-intent';
    }>['intent'];
    direction: WorkshopPreviewPackageIntentDirection;
  }> | Readonly<{ kind: 'proposal' }>;
  undo: WorkshopPreviewProposalUndo;
}>;

type PendingReleaseDocumentHydrationBase = Readonly<{
  requestId: string;
  sessionEpoch: number;
  registry: RegistryState;
  selections: readonly Readonly<{ packageId: string; version: string }>[];
  resources: readonly PendingReleaseDocumentResource[];
}>;

type PendingReleaseDocumentHydration =
  | (PendingReleaseDocumentHydrationBase & Readonly<{ lane: 'actual' }>)
  | (PendingReleaseDocumentHydrationBase & Readonly<{
      lane: 'proposal';
      proposal: PendingProposalCommit | null;
    }>);

type WorkerExecutionOutcome =
  | Readonly<{
    kind: 'state';
    packageIntentDirection?: WorkshopPreviewPackageIntentDirection | null;
  }>
  | Readonly<{
    kind: 'release-document-fetch-plan';
    requestId: string;
    resources: readonly Readonly<{ url: string; byteLength: number }>[];
  }>;

/**
 * Direction of a committed set-package-intent, matching the proposal action it
 * resolves to: clearing a never-installed addition removes the package
 * ('uninstall'), while clearing an installed pin only unlocks it and keeps the
 * install ('install'). Idempotent intents carry no direction at all.
 */
function packageIntentDirectionOf(input: Readonly<{
  intent: Extract<WorkshopPreviewWorkerRequest, {
    kind: 'set-package-intent';
  }>['intent'];
  previousIntent: WorkshopPreviewPackageIntent | undefined;
  actual: boolean;
}>): WorkshopPreviewPackageIntentDirection {
  switch (input.intent.operation) {
    case 'add-unlocked':
    case 'pin':
      return 'install';
    case 'remove':
      return 'uninstall';
    case 'clear':
      if (input.previousIntent?.operation === 'remove') return 'install';
      if (input.previousIntent?.operation === 'pin' && input.actual) {
        return 'install';
      }
      return 'uninstall';
  }
}

/**
 * An exact closure holds one release per package, but the actual lane can
 * need both releases of a package split by a partial upgrade. Each layer is
 * hydrated exactly, then the authenticated layers compose into one closure.
 */
async function hydrateReleaseDocumentLayers(
  input: Parameters<typeof hydrateExactReleaseDocumentClosureV1>[0],
): Promise<HydratedReleaseDocumentClosureV1> {
  const layers: (typeof input.selections[number])[][] = [];
  for (const selection of input.selections) {
    const layer = layers.find((candidate) => candidate.every(
      ({ packageId }) => packageId !== selection.packageId,
    ));
    if (layer === undefined) layers.push([selection]);
    else layer.push(selection);
  }
  if (layers.length <= 1) return hydrateExactReleaseDocumentClosureV1(input);
  const sources = await Promise.all(layers.map((selections) => (
    hydrateExactReleaseDocumentClosureV1({
      index: input.index,
      selections,
      documents: input.documents.filter((document) => selections.some(
        ({ packageId, version }) => (
          packageId === document.packageId && version === document.version
        ),
      )),
    })
  )));
  return composeHydratedReleaseDocumentEvidenceV1({
    sources,
    selections: input.selections,
  });
}

type WorkshopPreviewFirstCardMergeContextV1 = Readonly<{
  index: VerifiedPinnedRegistryIndexV1;
  snapshot: LocalSnapshotV1;
  binding: LocalCardManifestBindingV1;
  recognition: InstalledPackageRecognitionV1;
  stagedPackageIntents: ReadonlyMap<string, WorkshopPreviewPackageIntent>;
}>;

/** Test-only observation seam for import commit-fence coverage. */
type WorkshopPreviewWorkerAnalysisHooksV1 = Readonly<{
  onFirstCardMerge?(
    context: WorkshopPreviewFirstCardMergeContextV1,
  ): void | Promise<void>;
}>;

type WorkshopPreviewWorkerRuntimeOptions = Readonly<{
  postMessage(message: unknown, transfer?: readonly Transferable[]): void;
  acceptRegistrySnapshotBytes: WorkshopPreviewWorkerRegistryAcceptancePort;
  resolverKernel: LocalPreviewSolverKernelV1;
  now?: () => number;
  timer?: WorkshopPreviewWorkerTimer;
  hooks?: WorkshopPreviewWorkerAnalysisHooksV1;
}>;

type WorkshopPreviewWorkerAcceptedRegistrySnapshot = Readonly<{
  descriptor: RegistrySnapshotDescriptorWireV1;
  index: VerifiedPinnedRegistryIndexV1;
}>;

/** Production binds this to the Registry client's build-root-only acceptor. */
export type WorkshopPreviewWorkerRegistryAcceptancePort = (
  input: Readonly<{
    descriptorBytes: Uint8Array;
    indexBytes: Uint8Array;
    observedAtEpochMilliseconds: number;
  }>,
) => Promise<WorkshopPreviewWorkerAcceptedRegistrySnapshot>;

export type WorkshopPreviewWorkerTimer = Readonly<{
  set(callback: () => void, delayMilliseconds: number): unknown;
  clear(handle: unknown): void;
}>;

const MAX_TIMER_DELAY = 2_147_483_647;
const defaultTimer: WorkshopPreviewWorkerTimer = Object.freeze({
  set: (callback, delayMilliseconds) => globalThis.setTimeout(
    callback,
    delayMilliseconds,
  ),
  clear: (handle) => globalThis.clearTimeout(
    handle as ReturnType<typeof setTimeout>,
  ),
});

export class WorkshopPreviewWorkerRuntime {
  readonly #postMessage: WorkshopPreviewWorkerRuntimeOptions['postMessage'];
  readonly #acceptRegistrySnapshotBytes: WorkshopPreviewWorkerRegistryAcceptancePort;
  readonly #resolverKernel: LocalPreviewSolverKernelV1;
  readonly #now: () => number;
  readonly #timer: WorkshopPreviewWorkerTimer;
  readonly #hooks: WorkshopPreviewWorkerAnalysisHooksV1;

  #disposed = false;
  #latestRevision = -1;
  #latestActionId: string | null = null;
  #sessionEpoch = 0;
  #expiryTimer: unknown = null;
  #registry: RegistryState | null = null;
  #resolver: LocalPreviewResolverV1 | null = null;
  #registryAttempted = false;
  #snapshot: LocalSnapshotV1 | null = null;
  #hasImportedCard = false;
  #binding: LocalCardManifestBindingV1 | null = null;
  #recognition: InstalledPackageRecognitionV1 | null = null;
  #evidenceClosure: HydratedReleaseDocumentClosureV1 | null = null;
  #actualState: LocalPreviewActualStateV1 | null = null;
  #proposalState: LocalPreviewProposalStateV1 | null = null;
  #pendingHydration: PendingReleaseDocumentHydration | null = null;
  #readOnly = false;
  #lastStableProjection: LocalPreviewProjectionV1 =
    createEmptyLocalPreviewProjectionV1();
  #tavernApplySourceReadinessMemo: Readonly<{
    input: WorkshopTavernApplySourceInputV1;
    rejection: LocalPreviewTavernApplyRejectionV1 | null;
  }> | null = null;
  #tavernApplyPlanPreflightMemo: Readonly<{
    dependencies: readonly unknown[];
    rejection: LocalPreviewTavernApplyRejectionV1 | null;
  }> | null = null;

  readonly #packageIntentCoordinator =
    new WorkshopPreviewPackageIntentCoordinator();
  readonly #undo = new Array<WorkshopPreviewWorkerUndo>();
  readonly #packageContent = new Map<
    string,
    LocalPreviewPackageContentStateV1
  >();
  readonly #actualReleases = new Map<string, string>();
  readonly #seenActionIds = new Set<string>();
  constructor(options: WorkshopPreviewWorkerRuntimeOptions) {
    this.#postMessage = options.postMessage;
    this.#acceptRegistrySnapshotBytes = options.acceptRegistrySnapshotBytes;
    this.#resolverKernel = options.resolverKernel;
    this.#now = options.now ?? Date.now;
    this.#timer = options.timer ?? defaultTimer;
    this.#hooks = options.hooks ?? Object.freeze({});
  }

  dispose(): void {
    this.#disposed = true;
    this.#resolverKernel.dispose?.();
    this.#clearExpiryTimer();
    this.#registry = null;
    this.#resolver = null;
    this.#snapshot = null;
    this.#binding = null;
    this.#recognition = null;
    this.#evidenceClosure = null;
    this.#actualState = null;
    this.#proposalState = null;
    this.#pendingHydration = null;
    this.#tavernApplySourceReadinessMemo = null;
    this.#tavernApplyPlanPreflightMemo = null;
    this.#packageContent.clear();
    this.#packageIntentCoordinator.clear();
    this.#undo.length = 0;
    this.#actualReleases.clear();
    this.#seenActionIds.clear();
    this.#lastStableProjection = createEmptyLocalPreviewProjectionV1(
      'snapshot-expired',
    );
  }

  async handleMessage(input: unknown): Promise<boolean> {
    let tavernApplyRequest: WorkshopTavernApplyWorkerRequestV1 | null = null;
    try {
      tavernApplyRequest =
        workshopTavernApplyWorkerRequestCodec.decode(input).data;
    } catch {
      // Tavern application planning has an independent protocol lineage.
    }
    if (tavernApplyRequest !== null) {
      return this.#handleTavernApplyRequest(tavernApplyRequest);
    }

    let detailRequest: WorkshopLocalPreviewDetailRequest | null = null;
    try {
      detailRequest = decodeWorkshopLocalPreviewDetailRequest(input);
    } catch {
      // Selected preview details have their own bounded request lineage.
    }
    if (detailRequest !== null) {
      return this.#handleLocalPreviewDetailRequest(detailRequest);
    }

    let request: WorkshopPreviewWorkerRequest;
    try {
      request = decodeWorkshopPreviewWorkerRequest(input);
    } catch {
      return false;
    }
    if (this.#disposed) return false;

    if (!this.#acceptAction(request)) {
      this.#emit({
        kind: 'stale',
        sessionRevision: request.sessionRevision,
        actionId: request.actionId,
      });
      return true;
    }

    this.#prepareAction(request);
    const checkpoint = this.#captureActionCheckpoint();
    const diagnosticContext: { stage?: WorkshopPreviewImportStage } = {
      stage: request.kind === 'import-tavern-snapshot' ? 'snapshot-decode'
        : request.kind === 'prepare-actual-release-documents'
            || request.kind === 'complete-actual-release-documents' ? 'release-document-load'
            : request.kind === 'repair' || request.kind === 'complete-release-documents' ? 'automatic-check'
              : undefined,
    };
    let projectingResult = false;

    try {
      this.#emit({
        kind: 'progress',
        sessionRevision: request.sessionRevision,
        actionId: request.actionId,
        state: this.#createViewState(true),
      });
      const actionEpoch = this.#sessionEpoch;
      const outcome = await this.#execute(request, actionEpoch, diagnosticContext);
      if (!this.#isCurrent(request)) return true;
      if (actionEpoch !== this.#sessionEpoch && this.#readOnly) return true;
      if (outcome.kind === 'release-document-fetch-plan') {
        if (this.#snapshotHasExpired()) {
          this.#restoreActionCheckpoint(checkpoint);
          this.#commitSnapshotExpiry(true);
          return true;
        }
        this.#emit({
          kind: 'release-document-fetch-plan',
          sessionRevision: request.sessionRevision,
          actionId: request.actionId,
          requestId: outcome.requestId,
          resources: [...outcome.resources],
        });
        return true;
      }
      projectingResult = true;
      const state = this.#createViewState(
        false,
        outcome.packageIntentDirection ?? null,
      );
      projectingResult = false;
      if (this.#snapshotHasExpired()) {
        this.#restoreActionCheckpoint(checkpoint);
        this.#commitSnapshotExpiry(true);
        return true;
      }
      this.#emit({
        kind: 'state',
        sessionRevision: request.sessionRevision,
        actionId: request.actionId,
        state,
      });
    } catch (error) {
      if (error instanceof StaleActionCommitError) return true;
      if (!this.#isCurrent(request)) return true;
      this.#restoreActionCheckpoint(checkpoint);
      this.#expireIfNecessary(true);
      // One predicate decides both the failure code and its numbers, so a
      // measured limit always arrives with the dimension that produced it. The
      // `profileViolation` fallback below is defensive: today every limit comes
      // from a closure hydration or the projection, which already carry a
      // stage, but a limit that escaped without one must not lose its numbers.
      const profileViolation = profileViolationForError(error);
      let failure = this.#classifyError(error);
      const stage = diagnosticContext.stage
        ?? (projectingResult || profileViolation !== null ? 'automatic-check' : undefined);
      if (stage !== undefined) {
        failure = {
          ...failure,
          diagnostic: {
            stage,
            ...(failure.category === 'internal' ? {
              code: projectingResult ? 'LOCAL_PREVIEW_PROJECTION_INVALID' as const
                : workshopPreviewFailureStageCodes[stage],
            } : {}),
            ...(profileViolation === null ? {} : { profileViolation }),
          },
        };
      }
      if (failure.category === 'internal' || failure.category === 'resolver' || failure.category === 'input') {
        const failureId = reportCaughtWorkshopBrowserFailure(error, {
          subsystem: 'local-preview',
          operation: 'worker action',
        });
        failure = {
          ...failure,
          ...(failureId ? { failureId } : {}),
          ...(error instanceof Error ? { exception: error } : {}),
        };
      } else if (failure.code === 'REGISTRY_INVALID' && error instanceof Error) {
        failure = { ...failure, exception: error };
      }
      this.#emit({
        kind: 'error',
        sessionRevision: request.sessionRevision,
        actionId: request.actionId,
        failure,
      });
    }
    return true;
  }

  #handleTavernApplyRequest(
    request: WorkshopTavernApplyWorkerRequestV1,
  ): boolean {
    if (this.#disposed) return false;
    this.#expireIfNecessary(true);
    const { response, transfer } = respondToTavernApplyRequest(request, {
      readOnly: this.#readOnly,
      latestRevision: this.#latestRevision,
      registry: this.#registry,
      snapshot: this.#snapshot,
      recognition: this.#recognition,
      binding: this.#binding,
      proposal: this.#proposalState,
      evidenceClosure: this.#evidenceClosure,
      packageContent: this.#packageContent,
      createProjection: () => this.#createProjection(),
    });
    this.#emitTavernApply(response, transfer);
    return true;
  }

  #handleLocalPreviewDetailRequest(
    request: WorkshopLocalPreviewDetailRequest,
  ): boolean {
    if (this.#disposed) return false;
    this.#expireIfNecessary(true);
    this.#emitLocalPreviewDetail(respondToLocalPreviewDetailRequest(request, {
      latestRevision: this.#latestRevision,
      createInteractionProjection: () => this.#createInteractionProjection(),
      readPackageContent: (packageId, version) => this.#packageContent.get(
        localPreviewPackageContentKeyV1(packageId, version),
      ),
    }));
    return true;
  }

  #captureActionCheckpoint(): WorkshopPreviewWorkerActionCheckpoint {
    return createWorkshopPreviewWorkerActionCheckpoint({
      sessionEpoch: this.#sessionEpoch,
      readOnly: this.#readOnly,
      snapshot: this.#snapshot,
      hasImportedCard: this.#hasImportedCard,
      binding: this.#binding,
      recognition: this.#recognition,
      evidenceClosure: this.#evidenceClosure,
      actualState: this.#actualState,
      proposalState: this.#proposalState,
      packageContent: this.#packageContent,
      packageIntents: this.#packageIntentCoordinator,
      undo: this.#undo,
      actualReleases: this.#actualReleases,
      lastStableProjection: this.#lastStableProjection,
    });
  }

  #restoreActionCheckpoint(
    checkpoint: WorkshopPreviewWorkerActionCheckpoint,
  ): void {
    this.#snapshot = checkpoint.snapshot;
    this.#hasImportedCard = checkpoint.hasImportedCard;
    this.#binding = checkpoint.binding;
    this.#recognition = checkpoint.recognition;
    this.#evidenceClosure = checkpoint.evidenceClosure;
    this.#actualState = checkpoint.actualState;
    this.#proposalState = checkpoint.proposalState;
    restoreWorkshopPreviewWorkerCheckpointCollections(checkpoint, {
      packageContent: this.#packageContent,
      packageIntents: this.#packageIntentCoordinator,
      undo: this.#undo,
      actualReleases: this.#actualReleases,
    });
    if (
      this.#sessionEpoch === checkpoint.sessionEpoch
      && this.#readOnly === checkpoint.readOnly
    ) {
      this.#lastStableProjection = checkpoint.lastStableProjection;
    }
  }

  #acceptAction(request: WorkshopPreviewWorkerRequest): boolean {
    if (request.sessionRevision <= this.#latestRevision) return false;
    this.#latestRevision = request.sessionRevision;
    this.#latestActionId = null;
    if (this.#seenActionIds.has(request.actionId)) {
      this.#pendingHydration = null;
      return false;
    }
    this.#latestActionId = request.actionId;
    this.#seenActionIds.add(request.actionId);
    return true;
  }

  #prepareAction(request: WorkshopPreviewWorkerRequest): void {
    this.#resolverKernel.cancelCurrent?.();
    this.#expireIfNecessary(true);
    if (this.#readOnly) return;
    const completesHydration = request.kind === 'complete-release-documents'
      || request.kind === 'complete-actual-release-documents';
    const continuesHydration = completesHydration
      && this.#pendingHydration?.requestId === request.requestId;
    if (!continuesHydration) {
      this.#pendingHydration = null;
    }
    if (request.kind === 'set-package-intent') {
      this.#packageIntentCoordinator.stage(request.packageId, request.intent);
    } else if (!continuesHydration) {
      this.#packageIntentCoordinator.synchronizeDesired();
    }
  }

  #isCurrent(request: WorkshopPreviewWorkerRequest): boolean {
    return !this.#disposed
      && request.sessionRevision === this.#latestRevision
      && request.actionId === this.#latestActionId;
  }

  async #execute(
    request: WorkshopPreviewWorkerRequest,
    actionEpoch: number,
    diagnosticContext: { stage?: WorkshopPreviewImportStage },
  ): Promise<WorkerExecutionOutcome> {
    if (request.kind === 'bootstrap-registry') {
      await this.#bootstrapRegistry(request, actionEpoch);
      return { kind: 'state' };
    }

    if (request.kind === 'expire') {
      this.#expireIfNecessary(true);
      return { kind: 'state' };
    }

    this.#requireWritable();
    if (request.kind === 'import-card') {
      await this.#importCard(request, actionEpoch);
      return { kind: 'state' };
    }
    if (request.kind === 'import-tavern-snapshot') {
      const snapshot = decodeWorkshopTavernSnapshotBytes(
        request.snapshotBytes,
      );
      if (snapshot.snapshotId !== request.snapshotId) {
        throw new LocalSnapshotDecodeError(
          'LOCAL_SNAPSHOT_CARD_INVALID',
          'Tavern snapshot identity does not match its request',
        );
      }
      diagnosticContext.stage = 'snapshot-import';
      await this.#importSnapshot(
        request,
        actionEpoch,
        createLocalSnapshotFromVerifiedWorkshopTavern(
          snapshot,
          request.snapshotBytes.byteLength,
        ),
      );
      return { kind: 'state' };
    }
    if (request.kind === 'set-package-intent') {
      return this.#executePackageIntent(request, actionEpoch);
    }
    if (request.kind === 'select-component') {
      return this.#executeProposalAction(
        request,
        Object.freeze({
          kind: 'select-component',
          componentId: request.componentId,
        }),
        Object.freeze({ kind: 'proposal' }),
        actionEpoch,
      );
    }
    if (request.kind === 'undo') {
      this.#undoAction();
      return { kind: 'state' };
    }
    if (request.kind === 'reset-changes') {
      while (this.#undo.length > 0) this.#undoAction();
      return { kind: 'state' };
    }
    if (request.kind === 'apply-direct-switch') {
      const action = request.action;
      if (
        action.kind === 'set-owner-activation'
        && action.target.kind === 'component'
      ) {
        const componentId = action.target.id;
        const component = this.#proposalState?.components.find(
          ({ id }) => id === componentId,
        ) ?? this.#actualState?.components.find(
          ({ id }) => id === componentId,
        );
        if (component?.implementation == null) {
          return this.#executeProposalAction(
            request,
            Object.freeze({
              kind: 'set-component-selection',
              componentId,
              selected: action.enabled,
            }),
            Object.freeze({ kind: 'proposal' }),
            actionEpoch,
          );
        }
      }
      this.#applyDirectSwitch(request, action);
      return { kind: 'state' };
    }
    if (request.kind === 'repair') {
      return this.#executeProposalAction(
        request,
        Object.freeze({ kind: 'repair' }),
        Object.freeze({ kind: 'proposal' }),
        actionEpoch,
      );
    }
    if (request.kind === 'apply-package-content') {
      this.#applyPackageContent(
        request.packageId,
        request.version,
        request.operation,
      );
      return { kind: 'state' };
    }
    if (request.kind === 'prepare-actual-release-documents') {
      return this.#prepareActualReleaseDocuments(request, actionEpoch);
    }

    await this.#completeReleaseDocuments(request, actionEpoch, diagnosticContext);
    return { kind: 'state' };
  }

  async #bootstrapRegistry(
    request: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'bootstrap-registry';
    }>,
    actionEpoch: number,
  ): Promise<void> {
    if (this.#registry !== null) throw new RegistryAcceptanceError();
    this.#registryAttempted = true;
    let accepted;
    let resolver: LocalPreviewResolverV1;
    let cardManifestCatalog: PreparedLocalCardManifestCatalogV1;
    try {
      accepted = await this.#acceptRegistrySnapshotBytes({
        descriptorBytes: request.descriptorBytes,
        indexBytes: request.indexBytes,
        observedAtEpochMilliseconds: this.#now(),
      });
      resolver = createLocalPreviewResolverV1({
        registryIndex: accepted.index,
        kernel: this.#resolverKernel,
        isCancelled: () => this.#disposed || this.#readOnly,
      });
      cardManifestCatalog = prepareLocalCardManifestCatalogV1(accepted.index);
    } catch (error) {
      if (error instanceof RegistrySnapshotFreshnessError) throw error;
      if (error instanceof RegistryAcceptanceError) throw error;
      throw new RegistryAcceptanceError({ cause: error });
    }
    this.#assertCommitFence(request, actionEpoch, null);
    this.#registry = Object.freeze({
      descriptor: accepted.descriptor,
      index: accepted.index,
      cardManifestCatalog,
    });
    this.#resolver = resolver;
    this.#scheduleExpiry();
  }

  async #importCard(
    request: Extract<WorkshopPreviewWorkerRequest, { kind: 'import-card' }>,
    actionEpoch: number,
  ): Promise<void> {
    const snapshot = decodeLocalSnapshotBytes(request.cardBytes);
    return this.#importSnapshot(request, actionEpoch, snapshot);
  }

  async #importSnapshot(
    request: WorkshopPreviewWorkerRequest,
    actionEpoch: number,
    snapshot: LocalSnapshotV1,
  ): Promise<void> {
    const registry = this.#registry;
    const isFirstCard = !this.#hasImportedCard;
    const [binding, recognition] = registry
      ? await Promise.all([
        bindLocalSnapshotToCardManifest(snapshot, registry.cardManifestCatalog),
        Promise.resolve(recognizeInstalledPackageReleases(snapshot, registry.index)),
      ])
      : [null, null] as const;

    if (
      isFirstCard
      && registry
      && binding
      && recognition
      && this.#hooks.onFirstCardMerge
    ) {
      await this.#hooks.onFirstCardMerge(Object.freeze({
        index: registry.index,
        snapshot,
        binding,
        recognition,
        stagedPackageIntents: new Map(
          [...this.#packageIntentCoordinator.current].map(([packageId, intent]) => (
            [packageId, copyWorkshopPreviewPackageIntent(intent)!] as const
          )),
        ),
      }));
    }

    this.#assertCommitFence(request, actionEpoch, registry);
    if (!isFirstCard) {
      this.#actualReleases.clear();
      this.#clearTransientPlan();
    }
    this.#snapshot = snapshot;
    this.#binding = binding;
    this.#recognition = recognition;
    this.#evidenceClosure = null;
    this.#hasImportedCard = true;
    this.#rebuildActualReleases();
    this.#rebuildActualStateAndContent();
  }

  async #executePackageIntent(
    request: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'set-package-intent';
    }>,
    actionEpoch: number,
  ): Promise<WorkerExecutionOutcome> {
    if (this.#binding?.status === 'unsupported-card') {
      if (
        request.intent.operation === 'add-unlocked'
        || request.intent.operation === 'pin'
      ) {
        throw new PackageSelectionError();
      }
      const direction = packageIntentDirectionOf({
        intent: request.intent,
        previousIntent: this.#packageIntentCoordinator.current.get(
          request.packageId,
        ),
        actual: this.#hasCapturedInstalledPackage(request.packageId),
      });
      this.#applyUnsupportedPackageIntent(request.packageId, request.intent);
      return {
        kind: 'state',
        packageIntentDirection: direction,
      };
    }
    const registry = this.#requireRegistry();
    const pkg = registry.index.current.packages.find(
      (candidate) => candidate.packageId === request.packageId,
    );
    if (!pkg) throw new PackageSelectionError();
    if (pkg.availability === 'available' && (request.intent.operation === 'add-unlocked' || request.intent.operation === 'pin')) {
      const requestedVersion = request.intent.operation === 'pin' ? request.intent.version : null;
      const candidates = pkg.releases.filter(release => release.availability === 'available' && (requestedVersion === null || release.version === requestedVersion));
      if (candidates.length > 0 && candidates.every(release => release.counts.worldbookEntries + release.counts.characterEntries + release.counts.regexEntries === 0)) throw new PresetOnlyPackageSelectionError();
    }
    const packageType = request.packageId.startsWith('dlc:') ? 'dlc' : 'mod';
    if (
      request.intent.operation === 'add-unlocked'
      && (
        pkg.availability !== 'available'
        || !pkg.releases.some(({ availability }) => availability === 'available')
      )
    ) {
      throw new PackageSelectionError();
    }
    const pinVersion = request.intent.operation === 'pin'
      ? request.intent.version
      : null;
    const pinnedRelease = pinVersion !== null && pkg.availability === 'available'
      ? pkg.releases.find((release) => (
          release.version === pinVersion
          && release.availability === 'available'
        ))
      : null;
    if (request.intent.operation === 'pin') {
      if (pkg.availability !== 'available' || !pinnedRelease) {
        throw new PackageSelectionError();
      }
    }

    const proposal = this.#proposalState ?? createLocalPreviewProposalStateV1(
      this.#actualState,
    );
    const previousIntent = this.#packageIntentCoordinator.current.get(
      request.packageId,
    );
    if (this.#packageIntentCoordinator.desiredMatchesCurrent(request.packageId)) {
      // Idempotent intents change nothing and must not broadcast a direction.
      return { kind: 'state' };
    }
    const direction = packageIntentDirectionOf({
      intent: request.intent,
      previousIntent,
      actual: this.#actualReleases.has(request.packageId),
    });
    let action: LocalPreviewProposalActionV1;
    if (request.intent.operation === 'add-unlocked') {
      action = proposal.packages.some(({ id }) => id === request.packageId)
        ? { kind: 'unlock-package', packageId: request.packageId }
        : {
            kind: 'add-package',
            packageId: request.packageId,
            packageType,
          };
    } else if (request.intent.operation === 'pin' && pinnedRelease) {
      action = {
        kind: 'pin-package',
        selection: {
          packageId: request.packageId,
          packageType,
          version: pinnedRelease.version,
          artifactSha256: pinnedRelease.artifact.sha256,
        },
      };
    } else if (request.intent.operation === 'remove') {
      action = { kind: 'remove-package', packageId: request.packageId };
    } else if (previousIntent?.operation === 'remove') {
      action = {
        kind: 'add-package',
        packageId: request.packageId,
        packageType,
      };
    } else if (previousIntent?.operation === 'pin') {
      // A pinned package that was never actually installed leaves the
      // proposal entirely; an installed one only drops its hard pin.
      action = this.#actualReleases.has(request.packageId)
        ? { kind: 'unlock-package', packageId: request.packageId }
        : { kind: 'remove-package', packageId: request.packageId };
    } else if (previousIntent?.operation === 'add-unlocked') {
      action = { kind: 'remove-package', packageId: request.packageId };
    } else {
      throw new PackageSelectionError();
    }

    return this.#executeProposalAction(
      request,
      action,
      Object.freeze({
        kind: 'intent',
        packageId: request.packageId,
        intent: request.intent,
        direction,
      }),
      actionEpoch,
    );
  }

  #applyUnsupportedPackageIntent(
    packageId: string,
    intent: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'set-package-intent';
    }>['intent'],
  ): void {
    const previousIntent = this.#packageIntentCoordinator.current.get(packageId);
    if (intent.operation === 'remove') {
      if (!this.#hasCapturedInstalledPackage(packageId)) {
        throw new PackageSelectionError();
      }
    } else if (intent.operation !== 'clear' || previousIntent === undefined) {
      throw new PackageSelectionError();
    }
    this.#undo.push(Object.freeze({
      kind: 'direct-intent',
      ...this.#packageIntentCoordinator.captureUndo(packageId),
    }));
    this.#packageIntentCoordinator.commit(packageId, intent);
  }

  #hasCapturedInstalledPackage(packageId: string): boolean {
    return this.#actualReleases.has(packageId)
      || (
        this.#snapshot?.format === 'workshop-tavern-snapshot'
        && (this.#snapshot.tavern?.installation?.packages.some(
          (installed) => installed.packageId === packageId,
        ) ?? false)
      );
  }

  async #executeProposalAction(
    request: WorkshopPreviewWorkerRequest,
    action: LocalPreviewProposalActionV1,
    mutation: PendingProposalCommit['mutation'],
    actionEpoch: number,
  ): Promise<WorkerExecutionOutcome> {
    const registry = this.#requireRegistry();
    const proposal = this.#proposalState ?? createLocalPreviewProposalStateV1(
      this.#actualState,
    );
    const prepared = await prepareLocalPreviewProposalActionV1(proposal, {
      actionId: request.actionId,
      action,
      resolver: this.#requireResolver(),
    });
    this.#assertCommitFence(request, actionEpoch, registry);
    const intent = mutation.kind === 'intent'
      ? this.#packageIntentCoordinator.captureUndo(mutation.packageId)
      : null;
    const pending = Object.freeze({
      prepared,
      mutation,
      undo: Object.freeze({
        kind: 'proposal' as const,
        previousEvidenceClosure: this.#evidenceClosure,
        previousPackageContent: Object.freeze([...this.#packageContent]),
        intent,
      }),
    });

    if (prepared.result.status !== 'resolved') {
      this.#commitProposalAction(pending, null);
      return {
        kind: 'state',
        packageIntentDirection: pending.mutation.kind === 'intent'
          ? pending.mutation.direction
          : null,
      };
    }
    const selections = prepared.result.packages.map(({ packageId, version }) => (
      Object.freeze({ packageId, version })
    ));
    return this.#prepareReleaseDocumentSelections(
      request,
      selections,
      actionEpoch,
      'proposal',
      pending,
    );
  }

  #releaseDefaultsForClosure(
    selections: readonly LocalPreviewResolvedPackageSelectionV1[],
    closure: HydratedReleaseDocumentClosureV1,
  ): LocalPreviewReleaseDefaultsResultV1 {
    if (closure.status !== 'complete') {
      return {
        status: 'incomplete',
        releases: [],
        reason: 'resolution-incomplete',
      };
    }
    const documents = new Map(closure.releases.map((release) => (
      [localPreviewPackageContentKeyV1(release.packageId, release.version), release] as const
    )));
    const releases = selections.map((selection) => {
      const release = documents.get(localPreviewPackageContentKeyV1(
        selection.packageId,
        selection.version,
      ));
      if (!release) throw new PackageSelectionError();
      return {
        packageId: selection.packageId,
        packageType: selection.packageType,
        version: selection.version,
        artifactSha256: selection.artifactSha256,
        entries: Object.entries(release.document.entries).map(
          ([entryId, entry]) => ({
            entryId,
            kind: entry.type,
            defaultEnabled: entry.defaultEnabled,
          }),
        ),
      };
    });
    return { status: 'complete', releases };
  }

  #commitProposalAction(
    pending: PendingProposalCommit,
    hydratedTargetEvidence: HydratedReleaseDocumentClosureV1 | null,
  ): void {
    const releaseDefaults = pending.prepared.result.status === 'resolved'
      ? hydratedTargetEvidence === null
        ? null
        : this.#releaseDefaultsForClosure(
            pending.prepared.result.packages,
            hydratedTargetEvidence,
          )
      : null;
    this.#proposalState = commitPreparedLocalPreviewProposalActionV1(
      pending.prepared,
      releaseDefaults,
    );
    const targetSelections = pending.prepared.result.status === 'resolved'
      ? pending.prepared.result.packages.map(({ packageId, version }) => ({
          packageId,
          version,
        }))
      : [];
    this.#evidenceClosure = this.#composeEvidenceClosure(
      hydratedTargetEvidence,
      targetSelections,
    );
    if (pending.mutation.kind === 'intent') {
      this.#packageIntentCoordinator.commit(
        pending.mutation.packageId,
        pending.mutation.intent,
      );
    }
    this.#addPhysicalPackageContent();
    this.#synchronizePackageContentFromProposal();
    // Undo stacks record only commits that changed visible state: a
    // deterministic re-solve (e.g. repair reproducing the same result from
    // unchanged inputs) is not recorded, so idle clicks cannot pollute the
    // undo count. The domain frame is discarded in lockstep with skipping the
    // Worker frame so both stacks stay aligned.
    if (localPreviewProposalVisibleStateEqualV1(
      pending.prepared.before,
      this.#proposalState,
    ) && hydratedReleaseDocumentClosuresEquivalentV1(
      this.#evidenceClosure,
      pending.undo.previousEvidenceClosure,
    )) {
      this.#proposalState = discardLastLocalPreviewProposalUndoFrameV1(
        this.#proposalState,
      );
    } else {
      this.#undo.push(pending.undo);
    }
  }

  #composeEvidenceClosure(
    addition: HydratedReleaseDocumentClosureV1 | null,
    targetSelections: readonly Readonly<{
      packageId: string;
      version: string;
    }>[],
  ): HydratedReleaseDocumentClosureV1 | null {
    const sources = [this.#evidenceClosure, addition].filter(
      (candidate): candidate is HydratedReleaseDocumentClosureV1 => (
        candidate !== null
      ),
    );
    if (sources.length === 0) return null;
    const selections = new Map<string, Readonly<{
      packageId: string;
      version: string;
    }>>();
    for (const selection of this.#actualEvidenceSelections()) {
      selections.set(
        localPreviewPackageContentKeyV1(selection.packageId, selection.version),
        selection,
      );
    }
    for (const selection of targetSelections) {
      selections.set(
        localPreviewPackageContentKeyV1(selection.packageId, selection.version),
        selection,
      );
    }
    return composeHydratedReleaseDocumentEvidenceV1({
      sources,
      selections: [...selections.values()],
    });
  }

  #synchronizePackageContentFromProposal(): void {
    for (const pkg of this.#proposalState?.packages ?? []) {
      if (pkg.version === null) continue;
      const key = localPreviewPackageContentKeyV1(pkg.id, pkg.version);
      const content = this.#packageContent.get(key);
      if (!content) continue;
      this.#packageContent.set(
        key,
        synchronizeLocalPreviewPackageContentSwitchesV1(
          content,
          pkg.entries.map(({ entryId, enabled }) => ({ entryId, enabled })),
        ),
      );
    }
  }

  #applyDirectSwitch(
    request: WorkshopPreviewWorkerRequest,
    action: LocalPreviewDirectSwitchActionV1,
  ): void {
    const proposal = this.#proposalState ?? createLocalPreviewProposalStateV1(
      this.#actualState,
    );
    const previousEvidenceClosure = this.#evidenceClosure;
    const previousPackageContent = Object.freeze([...this.#packageContent]);
    this.#proposalState = applyLocalPreviewDirectSwitchActionV1(proposal, {
      actionId: request.actionId,
      action,
    });
    this.#synchronizePackageContentFromProposal();
    this.#undo.push(Object.freeze({
      kind: 'proposal',
      previousEvidenceClosure,
      previousPackageContent,
      intent: null,
    }));
  }

  #undoAction(): void {
    const undo = this.#undo.pop();
    if (!undo) throw new UndoUnavailableError();
    if (undo.kind === 'package-content') {
      this.#packageContent.set(undo.key, undo.previousPackageContent);
      return;
    }
    if (undo.kind === 'direct-intent') {
      this.#packageIntentCoordinator.restoreUndo(undo);
      return;
    }
    if (!this.#proposalState) throw new UndoUnavailableError();
    this.#proposalState = undoLocalPreviewProposalActionV1(this.#proposalState);
    this.#evidenceClosure = undo.previousEvidenceClosure;
    this.#packageContent.clear();
    for (const [key, content] of undo.previousPackageContent) {
      this.#packageContent.set(key, content);
    }
    if (undo.intent) this.#packageIntentCoordinator.restoreUndo(undo.intent);
  }

  #applyPackageContent(
    packageId: string,
    version: string,
    operation: LocalPreviewPackageContentOperationV1,
  ): void {
    const key = localPreviewPackageContentKeyV1(packageId, version);
    const current = this.#packageContent.get(key);
    if (!current) throw new PackageSelectionError();
    const next = applyLocalPreviewPackageContentOperationV1(current, operation);
    this.#packageContent.set(key, next);
    this.#undo.push(Object.freeze({
      kind: 'package-content',
      key,
      previousPackageContent: current,
    }));
  }

  #prepareActualReleaseDocuments(
    request: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'prepare-actual-release-documents';
    }>,
    actionEpoch: number,
  ): Extract<WorkerExecutionOutcome, {
    kind: 'release-document-fetch-plan';
  }> {
    if (!this.#snapshot || !this.#binding || !this.#recognition) {
      throw new CardAnalysisError();
    }
    const selections = [...this.#actualEvidenceSelections()].sort((left, right) => (
      compareUtf16CodeUnits(left.packageId, right.packageId)
        || compareUtf16CodeUnits(left.version, right.version)
    ));
    return this.#prepareReleaseDocumentSelections(
      request,
      selections,
      actionEpoch,
      'actual',
    );
  }

  #prepareReleaseDocumentSelections(
    request: WorkshopPreviewWorkerRequest,
    selections: readonly Readonly<{ packageId: string; version: string }>[],
    actionEpoch: number,
    lane: PendingReleaseDocumentHydration['lane'],
    proposal: PendingProposalCommit | null = null,
  ): Extract<WorkerExecutionOutcome, {
    kind: 'release-document-fetch-plan';
  }> {
    const registry = this.#requireRegistry();
    const resources: PendingReleaseDocumentResource[] = [];
    for (const selection of selections) {
      const pkg = registry.index.current.packages.find(
        (candidate) => candidate.packageId === selection.packageId,
      );
      if (!pkg) throw new PackageSelectionError();
      if (pkg.availability === 'withdrawn') {
        if (!pkg.releases.some(({ version }) => version === selection.version)) {
          throw new PackageSelectionError();
        }
        continue;
      }
      const release = pkg?.releases.find(
        (candidate) => candidate.version === selection.version,
      );
      if (!release) throw new PackageSelectionError();
      resources.push(Object.freeze({
        packageId: selection.packageId,
        version: selection.version,
        url: new URL(
          release.releaseDocument.pathname,
          registry.descriptor.contentBaseUrl,
        ).toString(),
        byteLength: release.releaseDocument.byteLength,
      }));
    }
    this.#assertCommitFence(request, actionEpoch, registry);
    const hydration = {
      requestId: request.actionId,
      sessionEpoch: actionEpoch,
      registry,
      selections: Object.freeze(selections.map((selection) => (
        Object.freeze({ ...selection })
      ))),
      resources: Object.freeze(resources),
    } as const;
    this.#pendingHydration = lane === 'proposal'
      ? Object.freeze({ ...hydration, lane, proposal })
      : Object.freeze({ ...hydration, lane });
    return Object.freeze({
      kind: 'release-document-fetch-plan',
      requestId: request.actionId,
      resources: Object.freeze(resources.map(({ url, byteLength }) => (
        Object.freeze({ url, byteLength })
      ))),
    });
  }

  async #completeReleaseDocuments(
    request: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'complete-release-documents' | 'complete-actual-release-documents';
    }>,
    actionEpoch: number,
    diagnosticContext: { stage?: WorkshopPreviewImportStage },
  ): Promise<void> {
    diagnosticContext.stage = 'release-document-load';
    const pending = this.#pendingHydration;
    this.#pendingHydration = null;
    if (
      !pending
      || pending.requestId !== request.requestId
      || pending.sessionEpoch !== actionEpoch
      || pending.registry !== this.#registry
      || pending.resources.length !== request.documents.length
      || (request.kind === 'complete-actual-release-documents')
        !== (pending.lane === 'actual')
    ) {
      throw new PackageSelectionError();
    }
    const documents = request.documents.map((document, index) => {
      const resource = pending.resources[index];
      if (!resource || document.bytes.byteLength !== resource.byteLength) {
        throw new PackageSelectionError();
      }
      return Object.freeze({
        packageId: resource.packageId,
        version: resource.version,
        bytes: document.bytes,
      });
    });
    const closure = await hydrateReleaseDocumentLayers({
      index: pending.registry.index,
      selections: pending.selections,
      documents,
    });
    this.#assertCommitFence(request, actionEpoch, pending.registry);
    if (pending.lane === 'actual') {
      this.#evidenceClosure = closure;
      this.#rebuildActualStateAndContent();
    } else if (pending.proposal) {
      diagnosticContext.stage = 'automatic-check';
      this.#commitProposalAction(pending.proposal, closure);
    } else {
      this.#evidenceClosure = this.#composeEvidenceClosure(
        closure,
        pending.selections,
      );
    }
  }

  #clearTransientPlan(): void {
    this.#pendingHydration = null;
    this.#evidenceClosure = null;
    this.#actualState = null;
    this.#proposalState = null;
    this.#packageContent.clear();
    this.#packageIntentCoordinator.clear();
    this.#undo.length = 0;
  }

  #rebuildActualReleases(): void {
    this.#actualReleases.clear();
    const installation = this.#snapshot?.tavern?.installation;
    if (installation !== null && installation !== undefined) {
      for (const pkg of installation.packages) {
        this.#actualReleases.set(pkg.packageId, pkg.version);
      }
      return;
    }
    const releasesByPackageId = new Map<string, InstalledPackageRecognitionV1[
      'releases'
    ]>();
    for (const release of this.#recognition?.releases ?? []) {
      const releases = releasesByPackageId.get(release.packageId) ?? [];
      releasesByPackageId.set(release.packageId, [...releases, release]);
    }
    for (const [packageId, releases] of releasesByPackageId) {
      const release = releases.length === 1 ? releases[0] : undefined;
      if (
        release
        && (
          release.status === 'available'
          || release.status === 'yanked'
          || release.status === 'withdrawn'
        )
      ) {
        this.#actualReleases.set(packageId, release.version);
      }
    }
  }

  #rebuildActualStateAndContent(): void {
    if (!this.#snapshot || !this.#binding || !this.#recognition) {
      this.#actualState = null;
      this.#proposalState = null;
      this.#packageContent.clear();
      return;
    }
    const actual = createLocalPreviewActualStateV1({
      snapshot: this.#snapshot,
      binding: this.#binding,
      recognition: this.#recognition,
      closure: this.#evidenceClosure,
    });
    const provisionalActual = this.#actualState;
    const currentProposal = this.#proposalState
      ?? createLocalPreviewProposalStateV1();
    this.#actualState = actual;
    this.#proposalState = provisionalActual === null
      ? selectLocalPreviewActualStateV1(currentProposal, actual)
      : hydrateLocalPreviewActualStateV1(currentProposal, actual);
    if (provisionalActual === null) {
      // Pre-card undo frames cannot restore a selected card safely.
      this.#undo.length = 0;
    }
    this.#packageContent.clear();
    this.#addPhysicalPackageContent();
  }

  /**
   * Opens a body workspace for each hydrated release that is physically
   * present. A proposal can hydrate such a release after the actual lane, so
   * commits add missing workspaces without replacing edited ones.
   */
  #addPhysicalPackageContent(): void {
    if (!this.#snapshot || !this.#recognition) return;
    for (const release of this.#evidenceClosure?.releases ?? []) {
      const key = localPreviewPackageContentKeyV1(release.packageId, release.version);
      if (this.#packageContent.has(key)) continue;
      const recognition = this.#recognition.releases.find((candidate) => (
        candidate.packageId === release.packageId
        && candidate.version === release.version
        && candidate.status === release.availability
      ));
      if (!recognition) continue;
      this.#packageContent.set(key, createLocalPreviewPackageContentStateV1({
        snapshot: this.#snapshot,
        recognition,
        release,
      }));
    }
  }

  /**
   * The actual lane covers each Ledger release plus any recognized physical
   * release of a Ledger package at another version. A partial apply can leave
   * physical content ahead of the Ledger, and source planning must verify it.
   */
  #actualEvidenceSelections(): readonly Readonly<{
    packageId: string;
    version: string;
  }>[] {
    const selections = new Map<string, Readonly<{
      packageId: string;
      version: string;
    }>>();
    for (const [packageId, version] of this.#actualReleases) {
      selections.set(
        localPreviewPackageContentKeyV1(packageId, version),
        Object.freeze({ packageId, version }),
      );
    }
    const ledgerPackageIds = new Set(
      this.#snapshot?.tavern?.installation?.packages.map(
        ({ packageId }) => packageId,
      ) ?? [],
    );
    for (const release of this.#recognition?.releases ?? []) {
      if (
        release.status !== 'available'
        || !ledgerPackageIds.has(release.packageId)
      ) {
        continue;
      }
      selections.set(
        localPreviewPackageContentKeyV1(release.packageId, release.version),
        Object.freeze({ packageId: release.packageId, version: release.version }),
      );
    }
    return [...selections.values()];
  }

  #expireIfNecessary(emit: boolean): void {
    if (this.#snapshotHasExpired()) this.#commitSnapshotExpiry(emit);
  }

  #snapshotHasExpired(): boolean {
    return this.#registry !== null
      && this.#now() >= Date.parse(this.#registry.descriptor.expiresAt);
  }

  #commitSnapshotExpiry(emit: boolean): void {
    if (!this.#registry || this.#readOnly) return;
    this.#resolverKernel.cancelCurrent?.();
    this.#readOnly = true;
    this.#pendingHydration = null;
    this.#sessionEpoch += 1;
    this.#clearExpiryTimer();
    if (emit && this.#latestActionId !== null) {
      this.#emit({
        kind: 'snapshot-expired',
        sessionRevision: this.#latestRevision,
        actionId: this.#latestActionId,
        state: this.#createViewState(false),
      });
    }
  }

  #scheduleExpiry(): void {
    this.#clearExpiryTimer();
    if (!this.#registry || this.#readOnly || this.#disposed) return;
    const remaining = Date.parse(this.#registry.descriptor.expiresAt) - this.#now();
    if (remaining <= 0) {
      this.#expireIfNecessary(true);
      return;
    }
    this.#expiryTimer = this.#timer.set(() => {
      this.#expiryTimer = null;
      if (remaining > MAX_TIMER_DELAY) {
        this.#scheduleExpiry();
      } else {
        this.#expireIfNecessary(true);
        if (!this.#readOnly) this.#scheduleExpiry();
      }
    }, Math.min(remaining, MAX_TIMER_DELAY));
  }

  #clearExpiryTimer(): void {
    if (this.#expiryTimer === null) return;
    this.#timer.clear(this.#expiryTimer);
    this.#expiryTimer = null;
  }

  #assertCommitFence(
    request: WorkshopPreviewWorkerRequest,
    actionEpoch: number,
    registry: RegistryState | null,
  ): void {
    this.#expireIfNecessary(true);
    if (
      !this.#isCurrent(request)
      || actionEpoch !== this.#sessionEpoch
      || this.#registry !== registry
    ) {
      throw new StaleActionCommitError();
    }
  }

  #requireRegistry(): RegistryState {
    if (!this.#registry) throw new RegistryNotReadyError();
    return this.#registry;
  }

  #requireResolver(): LocalPreviewResolverV1 {
    if (!this.#resolver) throw new RegistryNotReadyError();
    return this.#resolver;
  }

  #requireWritable(): void {
    this.#expireIfNecessary(true);
    if (this.#readOnly) throw new SnapshotReadOnlyError();
  }

  #createViewState(
    checking: boolean,
    packageIntentDirection: WorkshopPreviewPackageIntentDirection | null = null,
  ): WorkshopPreviewWorkerViewState {
    const card: WorkshopPreviewWorkerViewState['card'] = this.#snapshot === null
      ? null
      : this.#binding === null
        ? {
          status: 'generic',
          coreVersion: null,
        }
        : {
          status: this.#binding.status,
          coreVersion: this.#binding.coreVersion,
        };

    const projection = checking
      ? this.#lastStableProjection
      : this.#createProjection();
    const projectionVerdict = projection.graph.verdict;
    const analysis = this.#readOnly
      ? {
          status: 'no-verdict' as const,
          verdict: null,
          reason: 'snapshot-expired' as const,
        }
      : checking
        ? { status: 'checking' as const, verdict: null, reason: 'checking' as const }
      : this.#registry === null
        ? {
            status: 'no-verdict' as const,
            verdict: null,
            reason: this.#registryAttempted || this.#snapshot !== null
              ? 'check-incomplete' as const
              : 'initializing' as const,
          }
        : projectionVerdict;
    const state = workshopPreviewWorkerCurrentViewStateSchema.parse({
      analysis,
      readOnly: this.#readOnly,
      card,
      undoDepth: this.#undo.length,
      packageIntentDirection,
      projection,
    });
    if (!checking) this.#lastStableProjection = state.projection;
    return state;
  }

  #createProjection(): LocalPreviewProjectionV1 {
    return createLocalPreviewProjectionV1(this.#createProjectionInput());
  }

  #preflightTavernApplySource(): LocalPreviewTavernApplyRejectionV1 | null {
    const registry = this.#registry;
    const snapshot = this.#snapshot;
    const recognition = this.#recognition;
    if (
      registry === null
      || snapshot?.format !== 'workshop-tavern-snapshot'
      || recognition === null
    ) {
      this.#tavernApplySourceReadinessMemo = null;
      return Object.freeze({
        reason: 'source-evidence-unavailable',
        packageId: null,
        entryId: null,
      });
    }
    const index = registry.index.current;
    const evidenceClosure = this.#evidenceClosure;
    const previous = this.#tavernApplySourceReadinessMemo;
    if (
      previous?.input.index === index
      && previous.input.snapshot === snapshot
      && previous.input.recognition === recognition
      && previous.input.evidenceClosure === evidenceClosure
    ) {
      return previous.rejection;
    }
    const input: WorkshopTavernApplySourceInputV1 = {
      index,
      snapshot,
      recognition,
      evidenceClosure,
    };
    const rejection = preflightWorkshopTavernApplySourceV1(input);
    // Capture inputs are immutable. Apply planning still repeats validation.
    this.#tavernApplySourceReadinessMemo = { input, rejection };
    return rejection;
  }

  /**
   * Builds the same proposal plan Save would request, so the verdict cannot
   * report checks passed for a plan the Worker would then reject.
   */
  #preflightTavernApplyPlan(): LocalPreviewTavernApplyRejectionV1 | null {
    const registry = this.#registry;
    const snapshot = this.#snapshot;
    const recognition = this.#recognition;
    const binding = this.#binding;
    const proposal = this.#proposalState;
    const evidenceClosure = this.#evidenceClosure;
    if (
      registry === null
      || snapshot?.format !== 'workshop-tavern-snapshot'
      || !snapshot.tavern
      || recognition === null
      || binding === null
      || proposal === null
      || evidenceClosure === null
    ) return null;
    const dependencies = [
      registry.descriptor,
      registry.index.current,
      snapshot,
      recognition,
      binding,
      proposal,
      evidenceClosure,
      ...[...this.#packageContent].flat(),
    ];
    const previous = this.#tavernApplyPlanPreflightMemo;
    if (
      previous?.dependencies.length === dependencies.length
      && previous.dependencies.every((value, index) => value === dependencies[index])
    ) {
      return previous.rejection;
    }
    let rejection: LocalPreviewTavernApplyRejectionV1 | null = null;
    try {
      createWorkshopTavernApplyPlanDraft({
        mode: 'proposal',
        requestId: 'local-preview-plan-preflight',
        snapshotId: snapshot.tavern.snapshotId,
        sessionRevision: Math.max(0, this.#latestRevision),
        descriptor: registry.descriptor,
        index: registry.index.current,
        snapshot,
        binding,
        recognition,
        proposal,
        evidenceClosure,
        packageContent: this.#packageContent,
      });
    } catch (error) {
      if (!(error instanceof WorkshopTavernApplyPlanFailure)) {
        reportCaughtWorkshopBrowserFailure(error, {
          subsystem: 'tavern',
          operation: 'worker apply plan preflight',
        });
      }
      rejection = workshopTavernApplyPlanRejectionV1(error);
    }
    // Plan inputs are immutable; Save still rebuilds the plan at request time.
    this.#tavernApplyPlanPreflightMemo = { dependencies, rejection };
    return rejection;
  }

  #createProjectionInput() {
    const packageContent = new Map(
      [...this.#packageContent].map(([key, content]) => (
        [key, projectLocalPreviewPackageContentInventoryV1(content)] as const
      )),
    );
    return {
      registryIndex: this.#registry?.index ?? null,
      actual: this.#actualState,
      proposalState: this.#proposalState,
      closure: this.#evidenceClosure,
      packageContent,
      packageIntents: this.#packageIntentCoordinator.current,
      sessionRevision: Math.max(0, this.#latestRevision),
      checking: false,
      readOnly: this.#readOnly,
      tavernInstallationPackageIds: this.#snapshot?.format
        === 'workshop-tavern-snapshot'
        ? Object.freeze(this.#snapshot.tavern?.installation?.packages.map(
            ({ packageId }) => packageId,
          ) ?? [])
        : null,
      tavernSourcePlanRejection: this.#preflightTavernApplySource(),
      preflightTavernApplyPlan: () => this.#preflightTavernApplyPlan(),
      missingActualReason: this.#snapshot !== null && this.#registry === null
        ? 'network-incomplete'
        : 'pending-card-context',
    } as const;
  }

  #createInteractionProjection(): LocalPreviewInteractionProjectionV1 {
    const input = this.#createProjectionInput();
    const projection = createLocalPreviewProjectionV1(input);
    return createLocalPreviewInteractionProjectionV1({
      state: createLocalPreviewEffectiveProposalStateV1(input),
      graph: projection.graph,
      packageContent: input.packageContent,
      closure: input.closure,
      registryIndex: input.registryIndex,
      readOnly: this.#readOnly,
    });
  }

  #classifyError(error: unknown): WorkshopPreviewWorkerFailure {
    if (profileViolationForError(error) !== null) {
      return { category: 'action', code: 'CLIENT_PROFILE_LIMIT_EXCEEDED', stage: null };
    }
    if (error instanceof RegistryNotReadyError) {
      return { category: 'registry', code: 'REGISTRY_NOT_READY', stage: null };
    }
    if (error instanceof RegistryAcceptanceError) {
      return { category: 'registry', code: 'REGISTRY_INVALID', stage: null };
    }
    if (error instanceof RegistrySnapshotFreshnessError) {
      return { category: 'lifecycle', code: 'SNAPSHOT_EXPIRED', stage: null };
    }
    if (error instanceof SnapshotReadOnlyError) {
      return { category: 'lifecycle', code: 'READ_ONLY', stage: null };
    }
    if (isLocalSnapshotDecodeError(error)) {
      return mapLocalSnapshotDecodeErrorToWorkerFailure(error);
    }
    if (error instanceof LocalPreviewSolverFailureError) {
      return {
        category: 'resolver',
        code: 'RESOLVER_FAILED',
        stage: error.stage,
      };
    }
    if (error instanceof CardAnalysisError) {
      return {
        category: 'action',
        code: 'CARD_ANALYSIS_INCOMPLETE',
        stage: null,
      };
    }
    if (error instanceof PresetOnlyPackageSelectionError) {
      return {
        category: 'action',
        code: 'PACKAGE_SELECTION_INVALID',
        stage: null,
        reason: 'preset-only-package',
      };
    }
    if (error instanceof PackageSelectionError) {
      return {
        category: 'action',
        code: 'PACKAGE_SELECTION_INVALID',
        stage: null,
      };
    }
    if (error instanceof LocalPreviewProposalInvariantError) {
      return error.code === 'RESOLUTION_RESULT_INVALID'
        || error.code === 'ACTION_ID_REUSED'
        ? { category: 'internal', code: 'INTERNAL', stage: null }
        : {
            category: 'action',
            code: 'PACKAGE_SELECTION_INVALID',
            stage: null,
          };
    }
    if (error instanceof LocalPreviewPackageContentInvariantError) {
      return error.code === 'ENTRY_UNKNOWN' || error.code === 'ENTRY_UNAVAILABLE'
        ? {
            category: 'action',
            code: 'PACKAGE_SELECTION_INVALID',
            stage: null,
          }
        : { category: 'internal', code: 'INTERNAL', stage: null };
    }
    if (error instanceof UndoUnavailableError) {
      return { category: 'action', code: 'UNDO_UNAVAILABLE', stage: null };
    }
    if (error instanceof StaleActionCommitError) {
      return { category: 'internal', code: 'INTERNAL', stage: null };
    }
    if (error instanceof ReleaseDocumentClosureHydrationError) {
      return {
        category: 'action',
        code: 'RELEASE_DOCUMENT_CLOSURE_INVALID',
        stage: null,
      };
    }
    return { category: 'internal', code: 'INTERNAL', stage: null };
  }

  #emit(response: WorkshopPreviewWorkerResponse): void {
    if (this.#disposed) return;
    this.#postMessage(encodeWorkshopPreviewWorkerResponse(response));
  }

  #emitLocalPreviewDetail(
    response: WorkshopLocalPreviewDetailResponse,
  ): void {
    if (this.#disposed) return;
    this.#postMessage(encodeWorkshopLocalPreviewDetailResponse(response));
  }

  #emitTavernApply(
    response: WorkshopTavernApplyWorkerResponseV2,
    transfer: readonly Transferable[] = [],
  ): void {
    if (this.#disposed) return;
    this.#postMessage(
      workshopTavernApplyWorkerResponseCodec.encode(response),
      transfer,
    );
  }

}

class RegistryNotReadyError extends Error {}
class RegistryAcceptanceError extends Error {
  constructor(options?: ErrorOptions) {
    super('Workshop Registry snapshot acceptance failed', options);
    this.name = 'RegistryAcceptanceError';
  }
}
class SnapshotReadOnlyError extends Error {}
class CardAnalysisError extends Error {}
class PackageSelectionError extends Error {}
class PresetOnlyPackageSelectionError extends PackageSelectionError {}
class UndoUnavailableError extends Error {}
class StaleActionCommitError extends Error {}

export type WorkshopPreviewWorkerHost = Readonly<{
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<unknown>) => void,
  ): void;
  removeEventListener(
    type: 'message',
    listener: (event: MessageEvent<unknown>) => void,
  ): void;
  postMessage(message: unknown, transfer?: readonly Transferable[]): void;
}>;

export function attachWorkshopPreviewWorker(
  host: WorkshopPreviewWorkerHost,
  options: Omit<WorkshopPreviewWorkerRuntimeOptions, 'postMessage'>,
): () => void {
  const runtime = new WorkshopPreviewWorkerRuntime({
    ...options,
    postMessage: (message, transfer) => host.postMessage(message, transfer),
  });
  const onMessage = (event: MessageEvent<unknown>): void => {
    void runtime.handleMessage(event.data);
  };
  host.addEventListener('message', onMessage);
  return () => {
    host.removeEventListener('message', onMessage);
    runtime.dispose();
  };
}
