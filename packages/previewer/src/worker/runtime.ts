import { workshopReplacementEntries } from '@daoyuan/domain/entry-content/facts';
import { DAOYUAN_CORE_ID } from '@daoyuan/domain/entry-patch';
import type { CardBuiltinEntry, SourceContentHash } from '@daoyuan/domain/card-manifest';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { decodeWorkshopTavernSnapshotBytes } from '@daoyuan/domain/tavern';

import type { LocalPreviewActualStateV1 } from '@daoyuan/previewer/domain/actual-state';
import type { LocalCardManifestBindingV1 } from '@daoyuan/previewer/domain/card-manifest-binding';
import {
  LocalSnapshotDecodeError,
  type WorkshopPreviewImportStage,
} from '@daoyuan/previewer/domain/errors';
import type { InstalledPackageRecognitionV1 } from '@daoyuan/previewer/domain/installed-package-recognition';
import {
  decodeLocalSnapshotBytes,
  type LocalSnapshotV1,
} from '@daoyuan/previewer/domain/local-snapshot';
import {
  localPreviewPackageContentKeyV1,
  type LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import {
  createLocalPreviewProposalStateV1,
  prepareLocalPreviewProposalActionV1,
  undoLocalPreviewProposalActionV1,
  type LocalPreviewDirectSwitchActionV1,
  type LocalPreviewProposalActionV1,
  type LocalPreviewProposalStateV1,
} from '@daoyuan/previewer/domain/proposal';
import type { HydratedReleaseDocumentClosureV1 } from '@daoyuan/previewer/domain/release-document-closure';
import {
  localPreviewReplacementTargetKey,
  type LocalPreviewReplacementPreview,
  type LocalPreviewReplacementAnalysis,
} from '@daoyuan/previewer/domain/replacements';
import type { LocalPreviewResolverV1 } from '@daoyuan/previewer/domain/resolver/adapter';
import type { LocalPreviewSolverKernelV1 } from '@daoyuan/previewer/domain/resolver/kernel';
import {
  createLocalSnapshotFromVerifiedWorkshopTavern,
} from '@daoyuan/previewer/domain/tavern-local-snapshot';
import type { LocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';

import {
  decodeWorkshopLocalPreviewDetailRequest,
  encodeWorkshopLocalPreviewDetailResponse,
  isWorkshopLocalPreviewDetailMessage,
  type WorkshopLocalPreviewDetailRequest,
  type WorkshopLocalPreviewDetailResponse,
} from './detail-protocol';
import {
  decodeWorkshopPreviewWorkerRequest,
  encodeWorkshopPreviewWorkerResponse,
  encodeWorkshopPreviewWorkerStateResponse,
  type WorkshopPreviewPackageIntentDirection,
  type WorkshopPreviewWorkerRequest,
  type WorkshopPreviewWorkerResponse,
  type WorkshopPreviewWorkerViewState,
} from './protocol';
import {
  createWorkshopPreviewWorkerActionCheckpoint,
  EMPTY_WORKSHOP_PREVIEW_REPLACEMENT_SESSION,
  restoreWorkshopPreviewWorkerCheckpointCollections,
  type WorkshopPreviewReplacementSession,
  type WorkshopPreviewWorkerActionCheckpoint,
  type WorkshopPreviewWorkerUndo,
} from './runtime-action-checkpoint';
import {
  composeWorkshopPreviewEvidenceClosure,
  rebuildWorkshopPreviewActualReleases,
  rebuildWorkshopPreviewActualState,
} from './runtime-actual-state';
import { respondToLocalPreviewDetailRequest } from './runtime-detail';
import {
  PackageSelectionError,
  RegistryAcceptanceError,
  RegistryNotReadyError,
  SnapshotReadOnlyError,
  StaleActionCommitError,
  UndoUnavailableError,
  WorkshopPreviewWorkerMessageError,
  workshopPreviewWorkerActionFailure,
} from './runtime-errors';
import {
  WorkshopPreviewSnapshotExpiry,
  type WorkshopPreviewWorkerTimer,
} from './runtime-expiry';
import { WorkshopPreviewPackageIntentCoordinator } from './runtime-package-intents';
import {
  createEmptyWorkshopPreviewStableProjection,
  createWorkshopPreviewViewState,
  WorkshopPreviewProjectionMemo,
  type WorkshopPreviewProjectionState,
} from './runtime-projection';
import {
  applyWorkshopPreviewDirectSwitch,
  applyWorkshopPreviewPackageContent,
  commitWorkshopPreviewProposalAction,
  createWorkshopPreviewPendingProposalCommit,
  executeWorkshopPreviewPackageIntent,
  executeWorkshopPreviewPackageIntents,
  type PendingProposalCommit,
} from './runtime-proposal';
import {
  acceptWorkshopPreviewRegistrySnapshot,
  analyzeWorkshopPreviewSnapshot,
  requireWorkshopPreviewRegistry,
  type WorkshopPreviewRegistryState,
  type WorkshopPreviewWorkerAnalysisHooksV1,
  type WorkshopPreviewWorkerRegistryAcceptancePort,
} from './runtime-registry';
import {
  hydratePendingReleaseDocuments,
  hydrateWorkshopPreviewReleaseDocuments,
  WorkshopPreviewReleaseDocuments,
  workshopPreviewActualReleaseDocumentSelections,
  type PendingReleaseDocumentHydration,
  type WorkshopPreviewReleaseDocumentFetchPlan,
} from './runtime-release-documents';
import {
  refreshWorkshopPreviewReplacementView,
  workshopPreviewCoreReplacementSource,
  type WorkshopPreviewReplacementView,
} from './runtime-replacements';
import {
  respondToTavernApplyRequest,
  WorkshopTavernApplyPreflight,
} from './runtime-tavern-apply';
import {
  decodeWorkshopTavernApplyWorkerRequest,
  isWorkshopTavernApplyWorkerMessage,
  type WorkshopTavernApplyWorkerRequest,
  type WorkshopTavernApplyWorkerResponse,
} from './tavern-apply-protocol';

import type { WorkshopPreviewWorkerFailureReporter } from './failure-reporter';
export type { WorkshopPreviewWorkerTimer } from './runtime-expiry';
export type { WorkshopPreviewWorkerRegistryAcceptancePort } from './runtime-registry';
export type { WorkshopPreviewWorkerFailureReporter } from './failure-reporter';

type PendingHydration = PendingReleaseDocumentHydration<PendingProposalCommit>;

type WorkerExecutionOutcome =
  | Readonly<{
    kind: 'state';
    packageIntentDirection?: WorkshopPreviewPackageIntentDirection | null;
    analysis?: LocalPreviewReplacementAnalysis;
  }>
  | WorkshopPreviewReleaseDocumentFetchPlan;

/**
 * Port: the built-in originals an exact card's originals document proves
 * against its manifest, by stable entry ID. It never rejects; a document that
 * cannot be read yields none, and the next import asks again.
 */
export type WorkshopPreviewCoreOriginalsReader = (card: Readonly<{
  coreVersion: string;
  cardManifestHash: SourceContentHash;
  entries: readonly CardBuiltinEntry[];
}>) => Promise<ReadonlyMap<string, WorkshopEntryPatchJson>>;

type WorkshopPreviewWorkerRuntimeOptions = Readonly<{
  postMessage(message: unknown, transfer?: readonly Transferable[]): void;
  acceptRegistrySnapshotBytes: WorkshopPreviewWorkerRegistryAcceptancePort;
  resolverKernel: LocalPreviewSolverKernelV1;
  reportFailure: WorkshopPreviewWorkerFailureReporter;
  /** Without it, built-in originals restore only from an unmodified capture. */
  readCoreOriginals?: WorkshopPreviewCoreOriginalsReader;
  now?: () => number;
  timer?: WorkshopPreviewWorkerTimer;
  hooks?: WorkshopPreviewWorkerAnalysisHooksV1;
  ownsTransfers?: boolean;
}>;

export class WorkshopPreviewWorkerRuntime {
  readonly #postMessage: WorkshopPreviewWorkerRuntimeOptions['postMessage'];
  readonly #acceptRegistrySnapshotBytes: WorkshopPreviewWorkerRegistryAcceptancePort;
  readonly #resolverKernel: LocalPreviewSolverKernelV1;
  readonly #reportFailure: WorkshopPreviewWorkerFailureReporter;
  readonly #readCoreOriginals: WorkshopPreviewCoreOriginalsReader | null;
  readonly #now: () => number;
  readonly #hooks: WorkshopPreviewWorkerAnalysisHooksV1;
  readonly #ownsTransfers: boolean;
  readonly #expiry: WorkshopPreviewSnapshotExpiry;

  #disposed = false;
  #latestRevision = -1;
  #latestActionId: string | null = null;
  #sessionEpoch = 0;
  #registry: WorkshopPreviewRegistryState | null = null;
  #resolver: LocalPreviewResolverV1 | null = null;
  #registryAttempted = false;
  #snapshot: LocalSnapshotV1 | null = null;
  #hasImportedCard = false;
  #baseline = 0;
  #binding: LocalCardManifestBindingV1 | null = null;
  #recognition: InstalledPackageRecognitionV1 | null = null;
  #evidenceClosure: HydratedReleaseDocumentClosureV1 | null = null;
  #actualState: LocalPreviewActualStateV1 | null = null;
  #proposalState: LocalPreviewProposalStateV1 | null = null;
  #pendingHydration: PendingHydration | null = null;
  #replacements: WorkshopPreviewReplacementSession = EMPTY_WORKSHOP_PREVIEW_REPLACEMENT_SESSION;
  /** Derived from the committed state after each action; never edited on its own. */
  #replacementView: WorkshopPreviewReplacementView | null = null;
  #readOnly = false;
  #lastStableProjection: LocalPreviewProjectionV1 =
    createEmptyWorkshopPreviewStableProjection();
  readonly #projections = new WorkshopPreviewProjectionMemo();

  readonly #packageIntentCoordinator =
    new WorkshopPreviewPackageIntentCoordinator();
  readonly #releaseDocuments = new WorkshopPreviewReleaseDocuments<PendingProposalCommit>();
  readonly #tavernApplyPreflight: WorkshopTavernApplyPreflight;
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
    this.#reportFailure = options.reportFailure;
    this.#readCoreOriginals = options.readCoreOriginals ?? null;
    this.#tavernApplyPreflight = new WorkshopTavernApplyPreflight(options.reportFailure);
    this.#now = options.now ?? Date.now;
    this.#hooks = options.hooks ?? Object.freeze({});
    this.#ownsTransfers = options.ownsTransfers === true;
    this.#expiry = new WorkshopPreviewSnapshotExpiry({
      now: this.#now,
      timer: options.timer,
      expiresAt: () => this.#registry?.descriptor.expiresAt ?? null,
      isReadOnly: () => this.#readOnly,
      isDisposed: () => this.#disposed,
      enterReadOnly: () => {
        this.#resolverKernel.cancelCurrent?.();
        this.#readOnly = true;
        this.#tavernApplyPreflight.clear();
        this.#pendingHydration = null;
        this.#sessionEpoch += 1;
      },
      announce: () => {
        if (this.#latestActionId === null) return;
        this.#emit({
          kind: 'snapshot-expired',
          sessionRevision: this.#latestRevision,
          actionId: this.#latestActionId,
          state: this.#createViewState(false),
        });
      },
    });
  }

  dispose(): void {
    this.#disposed = true;
    this.#resolverKernel.dispose?.();
    this.#expiry.clear();
    this.#registry = null;
    this.#resolver = null;
    this.#snapshot = null;
    this.#binding = null;
    this.#recognition = null;
    this.#evidenceClosure = null;
    this.#releaseDocuments.clear();
    this.#actualState = null;
    this.#proposalState = null;
    this.#pendingHydration = null;
    this.#replacements = EMPTY_WORKSHOP_PREVIEW_REPLACEMENT_SESSION;
    this.#replacementView = null;
    this.#tavernApplyPreflight.clear();
    this.#packageContent.clear();
    this.#packageIntentCoordinator.clear();
    this.#undo.length = 0;
    this.#actualReleases.clear();
    this.#seenActionIds.clear();
    this.#lastStableProjection = createEmptyWorkshopPreviewStableProjection(
      'snapshot-expired',
    );
  }

  async handleMessage(input: unknown): Promise<boolean> {
    // Tavern application planning and selected preview details have their own
    // protocol lineages, named by a discriminant each request carries.
    const lineage = isWorkshopTavernApplyWorkerMessage(input)
      ? 'Tavern apply'
      : isWorkshopLocalPreviewDetailMessage(input)
        ? 'selected-detail'
        : 'Preview';
    let tavernApplyRequest: WorkshopTavernApplyWorkerRequest | null = null;
    let detailRequest: WorkshopLocalPreviewDetailRequest | null = null;
    let request: WorkshopPreviewWorkerRequest | null = null;
    try {
      if (lineage === 'Tavern apply') {
        tavernApplyRequest = decodeWorkshopTavernApplyWorkerRequest(input);
      } else if (lineage === 'selected-detail') {
        detailRequest = decodeWorkshopLocalPreviewDetailRequest(input);
      } else {
        request = decodeWorkshopPreviewWorkerRequest(input);
      }
    } catch (error) {
      if (this.#disposed) return false;
      // Only the owning page can post to this dedicated Worker, so a message
      // of no protocol is a request the page is awaiting.
      throw new WorkshopPreviewWorkerMessageError({
        cause: new AggregateError([error], `${lineage} request decoding failed`),
      });
    }
    if (tavernApplyRequest !== null) {
      return this.#handleTavernApplyRequest(tavernApplyRequest);
    }
    if (detailRequest !== null) {
      return this.#handleLocalPreviewDetailRequest(detailRequest);
    }
    if (request === null || this.#disposed) return false;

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
      if (outcome.kind === 'state') {
        await this.#refreshReplacementView(checkpoint, outcome.analysis);
        if (!this.#isCurrent(request)) return true;
      }
      if (actionEpoch !== this.#sessionEpoch && this.#readOnly) return true;
      if (outcome.kind === 'release-document-fetch-plan') {
        if (this.#expiry.hasExpired()) {
          this.#restoreActionCheckpoint(checkpoint);
          this.#expiry.commit(true);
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
      if (this.#expiry.hasExpired()) {
        this.#restoreActionCheckpoint(checkpoint);
        this.#expiry.commit(true);
        return true;
      }
      this.#emit({
        kind: 'state',
        sessionRevision: request.sessionRevision,
        actionId: request.actionId,
        state,
      });
      this.#releaseDocuments.retain(this.#evidenceClosure);
    } catch (error) {
      if (error instanceof StaleActionCommitError) return true;
      if (!this.#isCurrent(request)) return true;
      this.#restoreActionCheckpoint(checkpoint);
      this.#expiry.expireIfNecessary(true);
      this.#emit({
        kind: 'error',
        sessionRevision: request.sessionRevision,
        actionId: request.actionId,
        failure: workshopPreviewWorkerActionFailure(error, {
          stage: diagnosticContext.stage,
          projectingResult,
          reportFailure: this.#reportFailure,
        }),
      });
    }
    return true;
  }

  #handleTavernApplyRequest(
    request: WorkshopTavernApplyWorkerRequest,
  ): boolean {
    if (this.#disposed) return false;
    this.#expiry.expireIfNecessary(true);
    const { response, transfer } = respondToTavernApplyRequest(request, {
      ...this.#tavernApplyState(),
      latestRevision: this.#latestRevision,
      reportFailure: this.#reportFailure,
      readOnly: this.#readOnly,
      createProjection: () => this.#projections.projection(
        this.#projectionState(),
      ),
    }, this.#tavernApplyPreflight);
    this.#emitTavernApply(response, transfer);
    return true;
  }

  #handleLocalPreviewDetailRequest(
    request: WorkshopLocalPreviewDetailRequest,
  ): boolean {
    if (this.#disposed) return false;
    this.#expiry.expireIfNecessary(true);
    this.#emitLocalPreviewDetail(respondToLocalPreviewDetailRequest(request, {
      latestRevision: this.#latestRevision,
      reportFailure: this.#reportFailure,
      createInteractionProjection: ({ nodeKind, ownerId }) => {
        const node = this.#projections.interactionNode(
          this.#projectionState(),
          nodeKind,
          ownerId,
        );
        return { nodes: node === null ? [] : [node] };
      },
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
      baseline: this.#baseline,
      binding: this.#binding,
      recognition: this.#recognition,
      evidenceClosure: this.#evidenceClosure,
      actualState: this.#actualState,
      proposalState: this.#proposalState,
      packageContent: this.#packageContent,
      packageIntents: this.#packageIntentCoordinator,
      undo: this.#undo,
      actualReleases: this.#actualReleases,
      replacements: this.#replacements,
      replacementView: this.#replacementView,
      lastStableProjection: this.#lastStableProjection,
    });
  }

  #restoreActionCheckpoint(
    checkpoint: WorkshopPreviewWorkerActionCheckpoint,
  ): void {
    this.#snapshot = checkpoint.snapshot;
    this.#hasImportedCard = checkpoint.hasImportedCard;
    this.#baseline = checkpoint.baseline;
    this.#binding = checkpoint.binding;
    this.#recognition = checkpoint.recognition;
    this.#evidenceClosure = checkpoint.evidenceClosure;
    this.#actualState = checkpoint.actualState;
    this.#proposalState = checkpoint.proposalState;
    this.#replacements = checkpoint.replacements;
    this.#replacementView = checkpoint.replacementView;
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
    this.#expiry.expireIfNecessary(true);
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
    } else if (request.kind === 'set-package-intents') {
      for (const { packageId, intent } of request.intents) {
        this.#packageIntentCoordinator.stage(packageId, intent);
      }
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
      this.#expiry.expireIfNecessary(true);
      return { kind: 'state' };
    }

    this.#requireWritable();
    if (request.kind === 'import-card') {
      await this.#importCard(request, actionEpoch);
      return { kind: 'state' };
    }
    if (request.kind === 'import-tavern-snapshot') {
      const transferredBytes = request.snapshotBytes.byteLength;
      const snapshot = decodeWorkshopTavernSnapshotBytes(request.snapshotBytes);
      // A browser MessageEvent still references its buffer during synchronous
      // projection. Only the dedicated Worker owns that incoming transfer.
      const buffer = request.snapshotBytes.buffer;
      if (this.#ownsTransfers && buffer instanceof ArrayBuffer) {
        // transfer is newer than our minimum browser target.
        (buffer as ArrayBuffer & { transfer?(length: number): ArrayBuffer }).transfer?.(0);
      }
      request.snapshotBytes = new Uint8Array(0);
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
          transferredBytes,
        ),
      );
      return { kind: 'state' };
    }
    if (
      request.kind === 'set-package-intent'
      || request.kind === 'set-package-intents'
    ) {
      return this.#executePackageIntent(request, actionEpoch);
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
      this.#applyDirectSwitch(request, request.action);
      return { kind: 'state' };
    }
    if (request.kind === 'restore-replacement-targets') {
      this.#restoreReplacementTargets(request.targets);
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
      applyWorkshopPreviewPackageContent(
        request.packageId,
        request.version,
        request.operation,
        { packageContent: this.#packageContent, undo: this.#undo },
      );
      return { kind: 'state' };
    }
    if (request.kind === 'prepare-actual-release-documents') {
      return this.#prepareActualReleaseDocuments(request, actionEpoch);
    }

    const analysis = await this.#completeReleaseDocuments(request, actionEpoch, diagnosticContext);
    return { kind: 'state', analysis };
  }

  async #bootstrapRegistry(
    request: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'bootstrap-registry';
    }>,
    actionEpoch: number,
  ): Promise<void> {
    if (this.#registry !== null) throw new RegistryAcceptanceError();
    this.#registryAttempted = true;
    const accepted = await acceptWorkshopPreviewRegistrySnapshot(request, {
      acceptRegistrySnapshotBytes: this.#acceptRegistrySnapshotBytes,
      resolverKernel: this.#resolverKernel,
      reportFailure: this.#reportFailure,
      now: this.#now,
      isCancelled: () => this.#disposed || this.#readOnly,
    });
    this.#assertCommitFence(request, actionEpoch, null);
    this.#registry = accepted.registry;
    this.#resolver = accepted.resolver;
    this.#expiry.schedule();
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
    const analysis = registry
      ? await analyzeWorkshopPreviewSnapshot(snapshot, {
        registry,
        isFirstCard,
        hooks: this.#hooks,
        packageIntents: this.#packageIntentCoordinator.current,
      })
      : null;
    const originals = await this.#loadCoreOriginals(analysis?.binding ?? null, snapshot, null);

    this.#assertCommitFence(request, actionEpoch, registry);
    if (!isFirstCard) {
      this.#actualReleases.clear();
      this.#clearTransientPlan();
      this.#baseline += 1;
    }
    this.#replacements = { ...this.#replacements, originals };
    this.#snapshot = snapshot;
    this.#binding = analysis?.binding ?? null;
    this.#recognition = analysis?.recognition ?? null;
    this.#evidenceClosure = null;
    this.#hasImportedCard = true;
    rebuildWorkshopPreviewActualReleases(this.#actualReleases, {
      snapshot: this.#snapshot,
      recognition: this.#recognition,
    });
    this.#rebuildActualStateAndContent();
  }

  #packageIntentContext(): Parameters<typeof executeWorkshopPreviewPackageIntent>[1] {
    return {
      registry: this.#registry,
      snapshot: this.#snapshot,
      binding: this.#binding,
      actualState: this.#actualState,
      proposalState: this.#proposalState,
      actualReleases: this.#actualReleases,
      packageIntents: this.#packageIntentCoordinator,
      undo: this.#undo,
    };
  }

  async #executePackageIntent(
    request: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'set-package-intent' | 'set-package-intents';
    }>,
    actionEpoch: number,
  ): Promise<WorkerExecutionOutcome> {
    const step = request.kind === 'set-package-intent'
      ? executeWorkshopPreviewPackageIntent(request, this.#packageIntentContext())
      : executeWorkshopPreviewPackageIntents(request, this.#packageIntentContext());
    if (step.kind === 'state') return step;
    return this.#executeProposalAction(
      request,
      step.action,
      step.mutation,
      actionEpoch,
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
    const pending = createWorkshopPreviewPendingProposalCommit(
      prepared,
      mutation,
      {
        evidenceClosure: this.#evidenceClosure,
        packageContent: this.#packageContent,
        packageIntents: this.#packageIntentCoordinator,
      },
    );

    const committed: WorkerExecutionOutcome = {
      kind: 'state',
      packageIntentDirection: pending.mutation.kind === 'intents'
        ? pending.mutation.direction
        : null,
    };
    if (prepared.result.status !== 'resolved') {
      this.#commitProposalAction(pending, null);
      return committed;
    }
    const selections = prepared.result.packages.map(({ packageId, version }) => (
      Object.freeze({ packageId, version })
    ));
    const { hydration, fetchPlan } = this.#prepareReleaseDocumentSelections(
      request,
      selections,
      actionEpoch,
      'proposal',
      pending,
    );
    if (fetchPlan.resources.length > 0) return fetchPlan;
    // Every release is already verified (or withdrawn): commit without a
    // fetch round trip.
    this.#pendingHydration = null;
    const closure = await hydratePendingReleaseDocuments(hydration, []);
    const originals = await this.#loadCoreOriginals(this.#binding, this.#snapshot, closure);
    this.#assertCommitFence(request, actionEpoch, registry);
    this.#setCoreOriginals(originals);
    return { ...committed, analysis: this.#commitProposalAction(pending, closure) };
  }

  #commitProposalAction(
    pending: PendingProposalCommit,
    hydratedTargetEvidence: HydratedReleaseDocumentClosureV1 | null,
  ): LocalPreviewReplacementAnalysis | undefined {
    const committed = commitWorkshopPreviewProposalAction(
      pending,
      hydratedTargetEvidence,
      this.#actualEvidence(),
      {
        packageContent: this.#packageContent,
        packageIntents: this.#packageIntentCoordinator,
        undo: this.#undo,
      },
    );
    this.#proposalState = committed.proposalState;
    this.#evidenceClosure = committed.evidenceClosure;
    return committed.analysis;
  }

  #applyDirectSwitch(
    request: WorkshopPreviewWorkerRequest,
    action: LocalPreviewDirectSwitchActionV1,
  ): void {
    this.#proposalState = applyWorkshopPreviewDirectSwitch(
      request.actionId,
      action,
      {
        actualState: this.#actualState,
        proposalState: this.#proposalState,
        evidenceClosure: this.#evidenceClosure,
      },
      { packageContent: this.#packageContent, undo: this.#undo },
    );
  }

  /**
   * Records the player's request to restore patched entries to the content
   * their providers expect. Each target must be one the proposal patches whose
   * captured content differs; the intent is undone like a switch edit.
   */
  #restoreReplacementTargets(
    targets: readonly Readonly<{ packageId: string; entryId: string }>[],
  ): void {
    const observed = this.#replacementView?.preview.observed;
    const keys = targets.map((target) => localPreviewReplacementTargetKey(target));
    if (observed === undefined || keys.some((key) => observed.get(key) !== 'differs')) {
      throw new PackageSelectionError();
    }
    const previous = this.#replacements.restores;
    if (keys.every((key) => previous.has(key))) return;
    this.#undo.push(Object.freeze({ kind: 'replacement-restore', previousRestores: previous }));
    this.#replacements = Object.freeze({
      ...this.#replacements,
      restores: Object.freeze(new Set([...previous, ...keys])),
    });
  }

  /** Derives the replacement preview and expected-content hashes of the committed state. */
  async #refreshReplacementView(
    previous: WorkshopPreviewWorkerActionCheckpoint,
    proposed?: LocalPreviewReplacementAnalysis,
  ): Promise<void> {
    this.#replacementView = await refreshWorkshopPreviewReplacementView({
      previous,
      snapshot: this.#snapshot,
      binding: this.#binding,
      proposal: this.#proposalState,
      evidenceClosure: this.#evidenceClosure,
      packageContent: this.#packageContent,
      packageIntents: this.#packageIntentCoordinator.current,
      replacements: this.#replacements,
      proposed,
    });
  }

  #undoAction(): void {
    const undo = this.#undo.pop();
    if (!undo) throw new UndoUnavailableError();
    if (undo.kind === 'replacement-restore') {
      this.#replacements = Object.freeze({ ...this.#replacements, restores: undo.previousRestores });
      return;
    }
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
    for (const intent of undo.intents) {
      this.#packageIntentCoordinator.restoreUndo(intent);
    }
  }

  #prepareActualReleaseDocuments(
    request: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'prepare-actual-release-documents';
    }>,
    actionEpoch: number,
  ): WorkshopPreviewReleaseDocumentFetchPlan {
    const selections = workshopPreviewActualReleaseDocumentSelections({
      snapshot: this.#snapshot,
      binding: this.#binding,
      recognition: this.#recognition,
      actualReleases: this.#actualReleases,
    });
    return this.#prepareReleaseDocumentSelections(
      request,
      selections,
      actionEpoch,
      'actual',
    ).fetchPlan;
  }

  #prepareReleaseDocumentSelections(
    request: WorkshopPreviewWorkerRequest,
    selections: readonly Readonly<{ packageId: string; version: string }>[],
    actionEpoch: number,
    lane: PendingHydration['lane'],
    proposal: PendingProposalCommit | null = null,
  ): ReturnType<WorkshopPreviewReleaseDocuments<PendingProposalCommit>['prepare']> {
    const registry = this.#requireRegistry();
    const prepared = this.#releaseDocuments.prepare({
      requestId: request.actionId,
      sessionEpoch: actionEpoch,
      registry,
      selections,
      lane,
      proposal,
    });
    this.#assertCommitFence(request, actionEpoch, registry);
    this.#pendingHydration = prepared.hydration;
    return prepared;
  }

  async #completeReleaseDocuments(
    request: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'complete-release-documents' | 'complete-actual-release-documents';
    }>,
    actionEpoch: number,
    diagnosticContext: { stage?: WorkshopPreviewImportStage },
  ): Promise<LocalPreviewReplacementAnalysis | undefined> {
    diagnosticContext.stage = 'release-document-load';
    const pendingHydration = this.#pendingHydration;
    this.#pendingHydration = null;
    const { pending, closure } = await hydrateWorkshopPreviewReleaseDocuments(
      request,
      pendingHydration,
      { actionEpoch, registry: this.#registry },
    );
    const originals = await this.#loadCoreOriginals(this.#binding, this.#snapshot, closure);
    this.#assertCommitFence(request, actionEpoch, pending.registry);
    this.#setCoreOriginals(originals);
    if (pending.lane === 'actual') {
      this.#evidenceClosure = closure;
      this.#rebuildActualStateAndContent();
    } else if (pending.proposal) {
      diagnosticContext.stage = 'automatic-check';
      return this.#commitProposalAction(pending.proposal, closure);
    } else {
      this.#evidenceClosure = composeWorkshopPreviewEvidenceClosure(
        closure,
        pending.selections,
        this.#actualEvidence(),
      );
    }
    return undefined;
  }

  #clearTransientPlan(): void {
    this.#pendingHydration = null;
    this.#evidenceClosure = null;
    this.#actualState = null;
    this.#proposalState = null;
    this.#replacements = EMPTY_WORKSHOP_PREVIEW_REPLACEMENT_SESSION;
    this.#replacementView = null;
    this.#packageContent.clear();
    this.#packageIntentCoordinator.clear();
    this.#undo.length = 0;
  }

  async #loadCoreOriginals(
    binding: LocalCardManifestBindingV1 | null,
    snapshot: LocalSnapshotV1 | null,
    closure: HydratedReleaseDocumentClosureV1 | null,
  ): Promise<ReadonlyMap<string, WorkshopEntryPatchJson> | null> {
    if (!this.#readCoreOriginals || binding?.status !== 'exact') return null;
    const targets = new Set<string>();
    for (const { target } of snapshot?.tavern?.installation?.replacements ?? []) {
      if (target.packageId === DAOYUAN_CORE_ID) targets.add(target.entryId);
    }
    for (const { document } of closure?.releases ?? []) {
      for (const [, { target }] of workshopReplacementEntries(document.entries)) {
        if (target.packageId === DAOYUAN_CORE_ID) targets.add(target.entryId);
      }
    }
    if (!targets.size) return null;
    return this.#readCoreOriginals({
      coreVersion: binding.coreVersion,
      cardManifestHash: binding.cardManifestHash,
      entries: binding.manifest.entries.filter(entry => targets.has(entry.entryId)),
    });
  }

  #setCoreOriginals(originals: ReadonlyMap<string, WorkshopEntryPatchJson> | null): void {
    if (!originals?.size) return;
    const combined = new Map([...(this.#replacements.originals ?? []), ...originals]);
    this.#replacements = {
      ...this.#replacements,
      originals: combined,
      core: workshopPreviewCoreReplacementSource(this.#binding, this.#snapshot, combined),
    };
  }

  #rebuildActualStateAndContent(): void {
    const binding = this.#binding;
    const rebuilt = rebuildWorkshopPreviewActualState({
      snapshot: this.#snapshot,
      binding,
      recognition: this.#recognition,
      evidenceClosure: this.#evidenceClosure,
      actualState: this.#actualState,
      proposalState: this.#proposalState,
      coreOriginals: this.#replacements.originals,
    }, {
      packageContent: this.#packageContent,
      undo: this.#undo,
    });
    this.#actualState = rebuilt.actualState;
    this.#proposalState = rebuilt.proposalState;
    this.#replacements = Object.freeze({
      ...this.#replacements,
      core: rebuilt.core,
      installed: rebuilt.installedReplacements,
    });
  }

  /** The captured evidence the session's closure composes on top of. */
  #actualEvidence() {
    return {
      snapshot: this.#snapshot,
      recognition: this.#recognition,
      evidenceClosure: this.#evidenceClosure,
      actualReleases: this.#actualReleases,
      core: this.#replacements.core,
      installedReplacements: this.#replacements.installed,
    };
  }

  #assertCommitFence(
    request: WorkshopPreviewWorkerRequest,
    actionEpoch: number,
    registry: WorkshopPreviewRegistryState | null,
  ): void {
    this.#expiry.expireIfNecessary(true);
    if (
      !this.#isCurrent(request)
      || actionEpoch !== this.#sessionEpoch
      || this.#registry !== registry
    ) {
      throw new StaleActionCommitError();
    }
  }

  #requireRegistry(): WorkshopPreviewRegistryState {
    return requireWorkshopPreviewRegistry(this.#registry);
  }

  #requireResolver(): LocalPreviewResolverV1 {
    if (!this.#resolver) throw new RegistryNotReadyError();
    return this.#resolver;
  }

  #requireWritable(): void {
    this.#expiry.expireIfNecessary(true);
    if (this.#readOnly) throw new SnapshotReadOnlyError();
  }

  #createViewState(
    checking: boolean,
    packageIntentDirection: WorkshopPreviewPackageIntentDirection | null = null,
  ): WorkshopPreviewWorkerViewState {
    const state = createWorkshopPreviewViewState({
      ...this.#projectionState(),
      binding: this.#binding,
      registryAttempted: this.#registryAttempted,
      baseline: this.#baseline,
      undoDepth: this.#undo.length,
      lastStableProjection: this.#lastStableProjection,
    }, this.#projections, checking, packageIntentDirection);
    if (!checking) this.#lastStableProjection = state.projection;
    return state;
  }

  /** The Worker state a projection reads, at call time. */
  #projectionState(): WorkshopPreviewProjectionState {
    const tavernApply = this.#tavernApplyState();
    return {
      registry: this.#registry,
      snapshot: this.#snapshot,
      actualState: this.#actualState,
      proposalState: this.#proposalState,
      evidenceClosure: this.#evidenceClosure,
      packageContent: this.#packageContent,
      packageIntents: this.#packageIntentCoordinator.current,
      latestRevision: this.#latestRevision,
      readOnly: this.#readOnly,
      replacements: this.#replacementPreview(),
      preflightTavernApplyPlan: () => (
        this.#tavernApplyPreflight.plan(tavernApply)
      ),
      preflightSource: [this.#recognition, this.#binding, this.#replacementView],
    };
  }

  #replacementPreview(): LocalPreviewReplacementPreview | null {
    return this.#replacementView?.preview ?? null;
  }

  /** The Worker state a Tavern apply plan is built from, at call time. */
  #tavernApplyState() {
    return {
      registry: this.#registry,
      snapshot: this.#snapshot,
      recognition: this.#recognition,
      binding: this.#binding,
      proposal: this.#proposalState,
      evidenceClosure: this.#evidenceClosure,
      packageContent: this.#packageContent,
      replacements: this.#replacementView?.plan ?? null,
    };
  }

  #emit(response: WorkshopPreviewWorkerResponse): void {
    if (this.#disposed) return;
    this.#postMessage(
      'state' in response
        ? encodeWorkshopPreviewWorkerStateResponse(response)
        : encodeWorkshopPreviewWorkerResponse(response),
    );
  }

  #emitLocalPreviewDetail(
    response: WorkshopLocalPreviewDetailResponse,
  ): void {
    if (this.#disposed) return;
    this.#postMessage(encodeWorkshopLocalPreviewDetailResponse(response));
  }

  #emitTavernApply(
    response: WorkshopTavernApplyWorkerResponse,
    transfer: readonly Transferable[] = [],
  ): void {
    if (this.#disposed) return;
    this.#postMessage(
      response,
      transfer,
    );
  }

}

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
  /** Raises an uncaught error, which the page observes as a Worker `error` event. */
  reportError(error: unknown): void;
}>;

export function attachWorkshopPreviewWorker(
  host: WorkshopPreviewWorkerHost,
  options: Omit<WorkshopPreviewWorkerRuntimeOptions, 'postMessage' | 'ownsTransfers'>,
): () => void {
  const runtime = new WorkshopPreviewWorkerRuntime({
    ...options,
    ownsTransfers: true,
    postMessage: (message, transfer) => host.postMessage(message, transfer),
  });
  const onMessage = (event: MessageEvent<unknown>): void => {
    void runtime.handleMessage(event.data).catch((error: unknown) => {
      // A message this Worker can neither decode nor answer ends the
      // session through the page's Worker `error` listener, never silently.
      host.reportError(error);
    });
  };
  host.addEventListener('message', onMessage);
  return () => {
    host.removeEventListener('message', onMessage);
    runtime.dispose();
  };
}
