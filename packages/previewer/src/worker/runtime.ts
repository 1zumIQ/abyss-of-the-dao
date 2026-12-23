import { injectionId, isCardOwner } from '@daoyuan/content/workshop-identity';
import type { CardOriginalsLoadError, WorkshopCardOriginalsReader } from '@daoyuan/card-data/card-originals';
import { injectionReplacements } from '@daoyuan/card-data/character-pool-dlc';
import { planCharacterPool } from '@daoyuan/previewer/domain/character-pool';
import { RegistryClientProfileLimitExceededError } from '@daoyuan/domain/registry/snapshot';
import { createLocalPreviewCoreReplacementSource, historicalInjectionCandidates } from '@daoyuan/previewer/domain/core-originals';
import { cardEntryOwner, matchesCardReplacement } from '@daoyuan/domain/card-manifest';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import { decodeWorkshopTavernSnapshotBytes, type WorkshopTavernSnapshot } from '@daoyuan/domain/tavern';
import { CanonicalJsonTextIndex } from '@daoyuan/schema/canonical-json';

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
  type LocalPreviewResolverPortV1,
  previewDirectSwitch,
  createLocalPreviewProposalStateV1,
  prepareLocalPreviewProposalActionV1,
  undoLocalPreviewProposalActionV1,
  type LocalPreviewDirectSwitchActionV1,
  type LocalPreviewProposalActionV1,
  type LocalPreviewProposalStateV1,
} from '@daoyuan/previewer/domain/proposal';
import { composeHydratedReleaseDocumentEvidenceV1, hydratedReleaseLookup, previewReleaseEntries, ReleaseDocumentClosureHydrationError, type ExactPackageReleaseSelectionV1, type HydratedReleaseDocumentClosureV1 } from '@daoyuan/previewer/domain/release-document-closure';
import { canRestoreObservedContent } from '@daoyuan/previewer/domain/installed-content';
import {
  blockingReplacementTarget,
  localPreviewReplacementOriginal,
  localPreviewReplacementTargetKey,
  type LocalPreviewReplacementAnalysis,
} from '@daoyuan/previewer/domain/replacements';
import type { LocalPreviewSolverKernelV1 } from '@daoyuan/previewer/domain/resolver/kernel';
import {
  createLocalSnapshotFromVerifiedWorkshopTavern,
} from '@daoyuan/previewer/domain/tavern-local-snapshot';
import { createEmptyLocalPreviewProjectionV1, type LocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';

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
  type WorkshopPreviewIncompleteCheck,
  type WorkshopPreviewWorkerRequest,
  type WorkshopPreviewWorkerResponse,
  type WorkshopPreviewWorkerViewState,
} from './protocol';
import {
  createWorkshopPreviewWorkerActionCheckpoint,
  restoreWorkshopPreviewWorkerCheckpointCollections,
  type WorkshopPreviewWorkerActionCheckpoint,
  type WorkshopPreviewWorkerUndo,
} from './runtime-action-checkpoint';
import {
  workshopPreviewActualReleases,
  workshopPreviewEvidenceSelections,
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
  type WorkshopPreviewExpiryTimers,
} from './runtime-expiry';
import { WorkshopPreviewPackageIntentCoordinator } from './runtime-package-intents';
import {
  createWorkshopPreviewViewState,
  WorkshopPreviewProjectionMemo,
  type WorkshopPreviewProjectionState,
} from './runtime-projection';
import {
  applyWorkshopPreviewPackageContent,
  commitWorkshopPreviewProposalAction,
  evaluateProposal,
  type ProposalAction,
  type ProposalCandidate,
  executeWorkshopPreviewPackageIntent,
  executeWorkshopPreviewPackageIntents,
  type PendingProposalCommit,
  type ProposalOutcome,
  withPoolFallback,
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
  matchReleaseDocumentReply,
  WorkshopPreviewReleaseDocuments,
  workshopPreviewActualReleaseDocumentSelections,
  workshopPreviewTextBaseRequests,
  type PendingReleaseDocumentHydration as PendingHydration,
  type WorkshopPreviewReleaseDocumentFetchPlan,
} from './runtime-release-documents';
import {
  bindInstalledReplacements,
  refreshWorkshopPreviewReplacementView,
  EMPTY_WORKSHOP_PREVIEW_REPLACEMENT_SESSION,
  type WorkshopPreviewReplacementSession,
  type WorkshopPreviewReplacementView,
} from './runtime-replacements';
import {
  respondToTavernApplyRequest,
} from './runtime-tavern-apply';
import {
  decodeWorkshopTavernApplyWorkerRequest,
  encodeWorkshopTavernApplyWorkerResponse,
  isWorkshopTavernApplyWorkerMessage,
  type WorkshopTavernApplyWorkerRequest,
  type WorkshopTavernApplyWorkerResponse,
} from './tavern-apply-protocol';

import type { WorkshopPreviewWorkerFailureReporter } from './failure-reporter';
import { projectWorkshopWorkerException } from './worker-exception';
export type { WorkshopPreviewWorkerRegistryAcceptancePort } from './runtime-registry';
export type { WorkshopPreviewWorkerFailureReporter } from './failure-reporter';

type WorkerExecutionOutcome = ProposalOutcome | WorkshopPreviewReleaseDocumentFetchPlan;

/** Port: the originals of an exact card's requested built-in entries. It never rejects. */
export type WorkshopPreviewCoreOriginalsReader = WorkshopCardOriginalsReader['load'];

type WorkshopPreviewWorkerRuntimeOptions = Readonly<{
  postMessage(message: unknown, transfer?: readonly Transferable[]): void;
  acceptRegistrySnapshotBytes: WorkshopPreviewWorkerRegistryAcceptancePort;
  resolverKernel: LocalPreviewSolverKernelV1;
  reportFailure: WorkshopPreviewWorkerFailureReporter;
  /** Without it, built-in originals restore only from an unmodified capture. */
  readCoreOriginals?: WorkshopPreviewCoreOriginalsReader;
  now?: () => number;
  timers?: WorkshopPreviewExpiryTimers;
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
  #resolver: LocalPreviewResolverPortV1 | null = null;
  #registryAttempted = false;
  // Only the current action may roll back. A superseded asynchronous read
  // must not keep a former card, undo stack or evidence alive until it settles.
  #checkpoint: WorkshopPreviewWorkerActionCheckpoint | null = null;
  #snapshot: LocalSnapshotV1 | null = null;
  readonly #snapshotBodies = new WeakMap<LocalSnapshotV1, CanonicalJsonTextIndex>();
  #baseline = 0;
  #binding: LocalCardManifestBindingV1 | null = null;
  #recognition: InstalledPackageRecognitionV1 | null = null;
  #evidenceClosure: HydratedReleaseDocumentClosureV1 | null = null;
  #proposalState: LocalPreviewProposalStateV1 | null = null;
  #pendingHydration: PendingHydration | null = null;
  #replacements: WorkshopPreviewReplacementSession = EMPTY_WORKSHOP_PREVIEW_REPLACEMENT_SESSION;
  /** Derived from the committed state after each action; never edited on its own. */
  #replacementView: WorkshopPreviewReplacementView | null = null;
  #readOnly = false;
  #lastStableProjection: LocalPreviewProjectionV1 =
    createEmptyLocalPreviewProjectionV1();
  readonly #projections = new WorkshopPreviewProjectionMemo();

  readonly #packageIntentCoordinator =
    new WorkshopPreviewPackageIntentCoordinator();
  readonly #releaseDocuments = new WorkshopPreviewReleaseDocuments();
  readonly #undo = new Array<WorkshopPreviewWorkerUndo>();
  readonly #packageContent = new Map<
    string,
    LocalPreviewPackageContentStateV1
  >();
  #actualReleases: ReadonlyMap<string, string> = new Map();
  readonly #seenActionIds = new Set<string>();
  /** What the current action's checks could not finish; sent once with its state. */
  #incompleteCheck: WorkshopPreviewIncompleteCheck | undefined;
  constructor(options: WorkshopPreviewWorkerRuntimeOptions) {
    this.#postMessage = options.postMessage;
    this.#acceptRegistrySnapshotBytes = options.acceptRegistrySnapshotBytes;
    this.#resolverKernel = options.resolverKernel;
    this.#reportFailure = options.reportFailure;
    this.#readCoreOriginals = options.readCoreOriginals ?? null;
    this.#now = options.now ?? Date.now;
    this.#hooks = options.hooks ?? Object.freeze({});
    this.#ownsTransfers = options.ownsTransfers === true;
    this.#expiry = new WorkshopPreviewSnapshotExpiry({
      now: this.#now,
      timers: options.timers,
      expiresAt: () => this.#registry?.expiresAtEpochMilliseconds ?? null,
      isReadOnly: () => this.#readOnly,
      isDisposed: () => this.#disposed,
      enterReadOnly: () => {
        this.#resolverKernel.cancelCurrent?.();
        this.#readOnly = true;
        this.#projections.clear();
        this.#releaseDocuments.clear();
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
    this.#checkpoint = null;
    this.#resolver = null;
    this.#snapshot = null;
    this.#binding = null;
    this.#recognition = null;
    this.#releaseDocuments.clear();
    this.#clearTransientPlan();
    this.#projections.clear();
    this.#actualReleases = new Map();
    this.#seenActionIds.clear();
    this.#lastStableProjection = createEmptyLocalPreviewProjectionV1(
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
    this.#checkpoint = this.#captureActionCheckpoint();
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
        const view = await this.#deriveReplacementView(this.#checkpoint, outcome.analysis);
        if (!this.#isCurrent(request)) return true;
        this.#replacementView = view;
      }
      if (actionEpoch !== this.#sessionEpoch && this.#readOnly) return true;
      if (outcome.kind === 'release-document-fetch-plan') {
        if (this.#expiry.hasExpired()) {
          this.#restoreActionCheckpoint();
          this.#expiry.commit();
          return true;
        }
        this.#emit({
          ...outcome,
          sessionRevision: request.sessionRevision,
          actionId: request.actionId,
        });
        return true;
      }
      projectingResult = true;
      const state = this.#createViewState(
        false,
        outcome,
      );
      projectingResult = false;
      if (this.#expiry.hasExpired()) {
        this.#restoreActionCheckpoint();
        this.#expiry.commit();
        return true;
      }
      this.#emit({
        kind: 'state',
        sessionRevision: request.sessionRevision,
        actionId: request.actionId,
        ...(this.#incompleteCheck && { incompleteCheck: this.#incompleteCheck }),
        state,
      });
      if (request.kind === 'import-card' || request.kind === 'import-tavern-snapshot') {
        this.#releaseDocuments.retainInstalled(workshopPreviewEvidenceSelections({
          snapshot: this.#snapshot, recognition: this.#recognition, actualReleases: this.#actualReleases,
        }));
      } else if (!this.#readOnly) {
        this.#releaseDocuments.retain(this.#evidenceClosure);
      }
    } catch (error) {
      if (error instanceof StaleActionCommitError) return true;
      if (!this.#isCurrent(request)) return true;
      this.#restoreActionCheckpoint();
      this.#expiry.expireIfNecessary();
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
    } finally {
      if (this.#isCurrent(request)) this.#checkpoint = null;
    }
    return true;
  }

  #handleTavernApplyRequest(
    request: WorkshopTavernApplyWorkerRequest,
  ): boolean {
    if (this.#disposed) return false;
    this.#expiry.expireIfNecessary();
    const state = this.#projectionState();
    const { response, transfer } = respondToTavernApplyRequest(request, {
      ...state,
      currentDraft: () => this.#projections.draft(state),
    });
    this.#emitTavernApply(response, transfer);
    return true;
  }

  #handleLocalPreviewDetailRequest(
    request: WorkshopLocalPreviewDetailRequest,
  ): boolean {
    if (this.#disposed) return false;
    this.#expiry.expireIfNecessary();
    this.#emitLocalPreviewDetail(respondToLocalPreviewDetailRequest(request, {
      latestRevision: this.#latestRevision,
      replacements: this.#replacementView,
      reportFailure: this.#reportFailure,
      replacementOriginal: ({ target, ownerVersion }) => {
        const { core } = this.#replacements;
        const owner = hydratedReleaseLookup(this.#evidenceClosure)
          .get(localPreviewPackageContentKeyV1(target.packageId, ownerVersion));
        return localPreviewReplacementOriginal({
          core: core?.version === ownerVersion ? core : null,
          owners: new Map(owner ? [[target.packageId, owner]] : []),
          target,
        });
      },
      restoreChanges: (entryId, content) => {
        const { core } = this.#replacements;
        const expected = content ?? core?.original(entryId) ?? null;
        return expected === null ? null : core?.changes(entryId, expected) ?? null;
      },
      interactionNode: ({ nodeKind, ownerId }) => this.#projections.interactionNode(
        this.#projectionState(), nodeKind, ownerId,
      ),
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
      baseline: this.#baseline,
      binding: this.#binding,
      recognition: this.#recognition,
      evidenceClosure: this.#evidenceClosure,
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

  #restoreActionCheckpoint(): void {
    const checkpoint = this.#checkpoint;
    if (!checkpoint) return;
    this.#projections.clear();
    this.#snapshot = checkpoint.snapshot;
    this.#actualReleases = checkpoint.actualReleases;
    this.#baseline = checkpoint.baseline;
    this.#binding = checkpoint.binding;
    this.#recognition = checkpoint.recognition;
    this.#evidenceClosure = checkpoint.evidenceClosure;
    this.#proposalState = checkpoint.proposalState;
    this.#replacements = checkpoint.replacements;
    this.#replacementView = checkpoint.replacementView;
    restoreWorkshopPreviewWorkerCheckpointCollections(checkpoint, {
      packageContent: this.#packageContent,
      packageIntents: this.#packageIntentCoordinator,
      undo: this.#undo,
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
    this.#checkpoint = null;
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
    this.#expiry.expireIfNecessary();
    // A document reply continues the action that solved.
    if (!('requestId' in request)) this.#incompleteCheck = undefined;
    if (this.#readOnly) return;
    if (!('requestId' in request)) this.#pendingHydration = null;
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
      this.#expiry.expireIfNecessary();
      return { kind: 'state' };
    }

    this.#requireWritable();
    if (request.kind === 'import-card') {
      await this.#importCard(request, actionEpoch);
      return { kind: 'state' };
    }
    if (request.kind === 'import-tavern-snapshot') {
      const bodies = new CanonicalJsonTextIndex();
      let snapshot: WorkshopTavernSnapshot;
      try {
        snapshot = decodeWorkshopTavernSnapshotBytes(request.snapshotBytes, {
          previous: this.#snapshot ? this.#snapshotBodies.get(this.#snapshot) : undefined,
          current: bodies,
        });
      } finally {
        // MessageEvent retains its transfer even on rejection. The dedicated
        // Worker owns this buffer; other callers may still hold their input.
        const buffer = request.snapshotBytes.buffer;
        if (this.#ownsTransfers && buffer instanceof ArrayBuffer) {
          (buffer as ArrayBuffer & { transfer?(length: number): ArrayBuffer }).transfer?.(0);
        }
        request.snapshotBytes = new Uint8Array(0);
      }
      if (snapshot.snapshotId !== request.snapshotId) {
        throw new LocalSnapshotDecodeError(
          'LOCAL_SNAPSHOT_CARD_INVALID',
          'Tavern snapshot identity does not match its request',
        );
      }
      diagnosticContext.stage = 'snapshot-import';
      const local = createLocalSnapshotFromVerifiedWorkshopTavern(snapshot);
      this.#snapshotBodies.set(local, bodies);
      await this.#importSnapshot(request, actionEpoch, local);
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
      return this.#applyDirectSwitch(request, request.action, actionEpoch);
    }
    if (request.kind === 'restore-replacement-targets') {
      await this.#restoreReplacementTargets(request, actionEpoch);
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

    diagnosticContext.stage = 'release-document-load';
    const hydration = this.#pendingHydration;
    this.#pendingHydration = null;
    const reply = matchReleaseDocumentReply(request, hydration, actionEpoch, this.#registry);
    if (reply.fallback) return this.#commitProposalAction(reply.action, reply.fallback);
    return this.#finishHydration(request, reply.pending, reply.documents, diagnosticContext);
  }

  async #bootstrapRegistry(
    request: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'bootstrap-registry';
    }>,
    actionEpoch: number,
  ): Promise<void> {
    if (this.#registry !== null) throw new RegistryAcceptanceError({ cause: new Error('A Registry snapshot was already accepted') });
    this.#registryAttempted = true;
    const accepted = await acceptWorkshopPreviewRegistrySnapshot(request, {
      acceptRegistrySnapshotBytes: this.#acceptRegistrySnapshotBytes,
      resolverKernel: this.#resolverKernel,
      reportIncompleteCheck: (error) => {
        this.#incompleteCheck = {
          failureId: this.#recordFailure(error, 'preview_resolver_input'),
          reason: error.reason,
          exception: projectWorkshopWorkerException(error),
        };
      },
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
    const isFirstCard = this.#snapshot === null;
    const analysis = registry
      ? await analyzeWorkshopPreviewSnapshot(snapshot, {
        registry,
        isFirstCard,
        hooks: this.#hooks,
        packageIntents: this.#packageIntentCoordinator.current,
      })
      : null;
    this.#assertCommitFence(request, actionEpoch, registry);
    const core = await this.#resolveCore(analysis?.binding ?? null, snapshot, null);

    this.#assertCommitFence(request, actionEpoch, registry);
    if (!isFirstCard) {
      this.#projections.clear();
      this.#clearTransientPlan();
      this.#baseline += 1;
    }
    this.#replacements = { ...this.#replacements, core };
    this.#snapshot = snapshot;
    this.#binding = analysis?.binding ?? null;
    this.#recognition = analysis?.recognition ?? null;
    this.#evidenceClosure = null;
    this.#actualReleases = workshopPreviewActualReleases({
      snapshot: this.#snapshot,
      recognition: this.#recognition,
    });
    this.#rebuildActualStateAndContent();
  }

  #packageIntentContext(): Parameters<typeof executeWorkshopPreviewPackageIntent>[1] {
    return {
      registry: this.#registry,
      binding: this.#binding,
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
    const proposal = this.#proposalState ?? createLocalPreviewProposalStateV1();
    const prepared = await prepareLocalPreviewProposalActionV1(proposal, {
      actionId: request.actionId,
      action,
      resolver: this.#requireResolver(),
      addedBuiltins: this.#addedPackages(mutation),
    });
    this.#assertCommitFence(request, actionEpoch, registry);
    return this.#hydrateProposal(request, { ...prepared, mutation }, actionEpoch);
  }

  /** Packages the user added, by a committed intent or by this action's own. */
  #addedPackages(mutation: ProposalAction['mutation']): readonly string[] {
    const intents = new Map([
      ...this.#packageIntentCoordinator.current,
      ...(mutation.kind === 'intents' ? mutation.intents.map(({ packageId, intent }) => [packageId, intent] as const) : []),
    ]);
    return [...intents].flatMap(([packageId, { operation }]) => operation === 'add-unlocked' ? [packageId] : []);
  }

  async #hydrateProposal(request: WorkshopPreviewWorkerRequest, pending: PendingProposalCommit, epoch: number): Promise<WorkerExecutionOutcome> {
    if (pending.result.status !== 'resolved') {
      if (!pending.fallback) {
        return this.#commitProposalAction(pending, evaluateProposal(pending, null, this.#replacements.core, this.#replacements.installed));
      }
      // Only an unfinished solve is a failure; an unsatisfiable change simply does not apply.
      return this.#commitProposalAction(pending, pending.result.status === 'incomplete'
        ? withPoolFallback(pending.fallback, { reason: 'resolution-incomplete' }) : pending.fallback);
    }
    const { hydration, fetchPlan } = this.#prepareReleaseDocumentSelections(request, pending.result.packages, epoch, pending);
    if (fetchPlan.resources.length) return fetchPlan;
    this.#pendingHydration = null;
    return this.#finishHydration(request, hydration, []);
  }

  #commitProposalAction(action: ProposalAction, candidate: ProposalCandidate): ProposalOutcome {
    const committed = commitWorkshopPreviewProposalAction(action, candidate, this.#checkpoint!, {
      packageContent: this.#packageContent,
      packageIntents: this.#packageIntentCoordinator,
      undo: this.#undo,
    });
    this.#proposalState = committed.proposalState;
    this.#evidenceClosure = committed.evidenceClosure;
    this.#replacements = { ...this.#replacements, core: candidate.core };
    return {
      kind: 'state',
      ...(action.mutation.kind === 'intents'
        ? { packageIntentDirection: action.mutation.direction, skippedIntents: action.mutation.skipped } : {}),
      analysis: candidate.switchAction ? undefined : candidate.analysis,
    };
  }

  #applyDirectSwitch(
    request: WorkshopPreviewWorkerRequest,
    action: LocalPreviewDirectSwitchActionV1,
    epoch: number,
  ) {
    const before = this.#proposalState ?? createLocalPreviewProposalStateV1();
    const snapshot = previewDirectSwitch(before, { actionId: request.actionId, action });
    return this.#planPool(request, epoch, { before, actionId: request.actionId, mutation: { kind: 'proposal' } }, {
      snapshot, switchAction: action, closure: this.#evidenceClosure, core: this.#replacements.core,
      analysis: this.#replacementView?.proposed ?? undefined,
    });
  }

  /** Hold the first candidate across the optional solve and any one-use document requests. */
  async #planPool(
    request: WorkshopPreviewWorkerRequest,
    epoch: number,
    action: ProposalAction,
    candidate: ProposalCandidate,
  ): Promise<WorkerExecutionOutcome> {
    const registry = this.#registry;
    const { first, retry } = planCharacterPool(candidate, registry?.index);
    const fallback = first === candidate.snapshot ? candidate : { ...candidate, snapshot: first };
    if (!retry) return this.#commitProposalAction(action, fallback);
    const prepared = await prepareLocalPreviewProposalActionV1(action.before, {
      ...retry, actionId: action.actionId, resolver: this.#requireResolver(),
      addedBuiltins: this.#addedPackages(action.mutation),
    });
    this.#assertCommitFence(request, epoch, registry);
    return this.#hydrateProposal(request, { ...prepared, mutation: action.mutation, fallback }, epoch);
  }

  /**
   * Records the player's request to restore patched entries to the content
   * their providers expect, and unpatched built-in entries to their original.
   * Each target must be one whose captured content differs; the intent is
   * undone like a switch edit. An original no capture or earlier read proves
   * is read and verified first, and none leaves everything as it was.
   */
  async #restoreReplacementTargets(
    request: Extract<WorkshopPreviewWorkerRequest, { kind: 'restore-replacement-targets' }>,
    epoch: number,
  ): Promise<void> {
    const view = this.#replacementView;
    const keys = request.targets.map((target) => localPreviewReplacementTargetKey(target));
    const originals = request.targets.filter((_, index) => view?.restorable.has(keys[index]!));
    if (!view || keys.some((key) => !view.restorable.has(key) && !canRestoreObservedContent(view.observed.get(key)))) {
      throw new PackageSelectionError('target-not-restorable');
    }
    const previous = this.#replacements.restores;
    if (keys.every((key) => previous.has(key))) return;
    if (originals.some(({ entryId }) => this.#replacements.core?.original(entryId) == null)) {
      const registry = this.#registry;
      const core = await this.#resolveCore(this.#binding, this.#snapshot, null, this.#replacements.core, undefined,
        originals.map(({ entryId }) => entryId));
      this.#assertCommitFence(request, epoch, registry);
      if (!core || originals.some(({ entryId }) => core.original(entryId) === null)) {
        throw core?.unavailable
          ? new PackageSelectionError('original-unreachable', { failureId: core.unavailable.failureId })
          : new PackageSelectionError('original-unavailable');
      }
      const edited = new Set(core.modifiedEntries());
      if (originals.some(({ entryId }) => !edited.has(entryId))) throw new PackageSelectionError('target-not-restorable');
      this.#replacements = { ...this.#replacements, core };
    }
    this.#undo.push(Object.freeze({ kind: 'replacement-restore', previousRestores: previous }));
    this.#replacements = Object.freeze({
      ...this.#replacements,
      restores: Object.freeze(new Set([...previous, ...keys])),
    });
  }

  /** Derives the replacement preview and expected-content hashes of the committed state. */
  #deriveReplacementView(
    previous: WorkshopPreviewWorkerActionCheckpoint,
    proposed?: LocalPreviewReplacementAnalysis,
  ): Promise<WorkshopPreviewReplacementView> {
    return refreshWorkshopPreviewReplacementView({
      // Only an edit on this card can reuse its view. A pending digest on
      // a new card must not keep the old undo and release evidence alive.
      previous: previous.snapshot === this.#snapshot ? previous : undefined,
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
    if (undo.kind === 'switch') {
      if (undo.previous) this.#packageContent.set(...undo.previous);
      return;
    }
    this.#evidenceClosure = undo.previousEvidenceClosure;
    this.#replacements = { ...this.#replacements, core: undo.previousCore };
    this.#packageContent.clear();
    for (const [key, content] of undo.previousPackageContent) {
      this.#packageContent.set(key, content);
    }
    if (undo.intents.length) this.#packageIntentCoordinator.restoreUndo(...undo.intents);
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
    ).fetchPlan;
  }

  #prepareReleaseDocumentSelections(
    request: WorkshopPreviewWorkerRequest,
    selections: readonly ExactPackageReleaseSelectionV1[],
    actionEpoch: number,
    proposal: PendingProposalCommit | null = null,
    history?: PendingHydration['history'],
  ) {
    const registry = this.#requireRegistry();
    const prepared = this.#releaseDocuments.prepare({
      requestId: request.actionId,
      sessionEpoch: actionEpoch,
      registry,
      selections,
      proposal,
      history,
    });
    this.#assertCommitFence(request, actionEpoch, registry);
    this.#pendingHydration = prepared.hydration;
    return prepared;
  }

  async #finishHydration(
    request: WorkshopPreviewWorkerRequest,
    pending: PendingHydration,
    documents: Parameters<typeof hydratePendingReleaseDocuments>[1],
    diagnosticContext?: { stage?: WorkshopPreviewImportStage },
  ): Promise<WorkerExecutionOutcome> {
    const { registry, sessionEpoch, proposal } = pending;
    let result;
    try {
      result = await this.#readProposalEvidence(request, pending, documents);
    } catch (error) {
      const limited = error instanceof RegistryClientProfileLimitExceededError;
      const unverified = error instanceof ReleaseDocumentClosureHydrationError && error.reason === 'document-verification-failed';
      if (!proposal?.fallback || !(limited || unverified)) throw error;
      this.#assertCommitFence(request, sessionEpoch, registry);
      return this.#commitProposalAction(proposal, withPoolFallback(proposal.fallback, limited
        ? { reason: 'size-limit-exceeded' }
        : { reason: 'document-verification-failed', failureId: this.#recordFailure(error, 'preview_optional_pool') }));
    }
    this.#assertCommitFence(request, sessionEpoch, registry);
    if ('kind' in result) return result;
    const { closure, core } = result;
    if (!proposal) {
      this.#replacements = { ...this.#replacements, core };
      this.#evidenceClosure = closure;
      this.#rebuildActualStateAndContent(result.bound);
      return { kind: 'state' };
    }
    if (diagnosticContext) diagnosticContext.stage = 'automatic-check';
    const candidate = evaluateProposal(proposal, closure, core, this.#replacements.installed, this.#replacements.restores);
    if (!proposal.fallback) return this.#planPool(request, sessionEpoch, proposal, candidate);
    return this.#commitProposalAction(proposal, candidate.analysis && !blockingReplacementTarget(candidate.analysis)
      ? candidate : proposal.fallback);
  }

  async #readProposalEvidence(
    request: WorkshopPreviewWorkerRequest,
    pending: PendingHydration,
    documents: Parameters<typeof hydratePendingReleaseDocuments>[1],
  ) {
    const { registry, sessionEpoch, proposal } = pending;
    let closure = await hydratePendingReleaseDocuments(pending, documents);
    this.#assertCommitFence(request, sessionEpoch, registry);
    let history = pending.history;
    if (!history) {
      const bound = proposal ? undefined : bindInstalledReplacements(this.#snapshot, closure);
      let core = await this.#resolveCore(this.#binding, this.#snapshot, proposal ? closure : null, proposal?.fallback?.core, proposal?.direct.core?.installedBuiltinDlcs);
      this.#assertCommitFence(request, sessionEpoch, registry);
      const { cards, releases } = workshopPreviewTextBaseRequests(
        closure, core, proposal ? 'proposal' : bound,
      );
      if (core && this.#readCoreOriginals && (cards.size || core.history.size)) {
        const originals = new Map<string, ReadonlyMap<string, WorkshopEntryPatchJson>>();
        for (const [coreVersion, ids] of cards) {
          const retained = new Map<string, WorkshopEntryPatchJson>();
          const known = core.history.get(coreVersion);
          for (const id of ids) {
            const entry = known?.get(id);
            if (entry !== undefined) retained.set(id, entry);
          }
          originals.set(coreVersion, retained);
          if (retained.size === ids.size) continue;
          const card = registry.cardManifestCatalog.getManifest(coreVersion);
          if (!card) continue;
          // History can only supply an original for the same physical kind and Manifest owner.
          const current = core;
          const entries = card.manifest.entries.filter(entry => ids.has(entry.entryId) && !retained.has(entry.entryId)
            && matchesCardReplacement(card.manifest, entry, cardEntryOwner(current, entry.entryId),
              current.definitions.get(entry.entryId)?.kind));
          if (!entries.length) continue;
          const read = await this.#readCoreOriginals({
            coreVersion, entries, cardManifestHash: await card.loadCardManifestHash(),
          });
          this.#assertCommitFence(request, sessionEpoch, registry);
          if (read.status === 'unavailable') {
            core = { ...core, unavailable: this.#originalsUnavailable(read.error) };
            continue;
          }
          for (const { entryId } of entries) {
            const original = read.originals.get(entryId);
            if (original !== undefined) retained.set(entryId, original);
          }
        }
        core = { ...core, history: originals };
      }
      history = { core, selected: closure, bound };
      if (releases.length) {
        const { hydration, fetchPlan } = this.#prepareReleaseDocumentSelections(
          request, releases, sessionEpoch, proposal, history,
        );
        if (fetchPlan.resources.length) return fetchPlan;
        pending = hydration;
        this.#pendingHydration = null;
        closure = await hydratePendingReleaseDocuments(pending, []);
      }
    }
    if (pending.history) {
      const { selected } = history;
      closure = composeHydratedReleaseDocumentEvidenceV1({
        sources: [selected, closure], selections: [...selected.releases, ...selected.withdrawn, ...pending.selections],
      });
    }
    return { closure, core: history.core, bound: history.bound };
  }

  #clearTransientPlan(): void {
    this.#pendingHydration = null;
    this.#evidenceClosure = null;
    this.#proposalState = null;
    this.#replacements = EMPTY_WORKSHOP_PREVIEW_REPLACEMENT_SESSION;
    this.#replacementView = null;
    this.#packageContent.clear();
    this.#packageIntentCoordinator.clear();
    this.#undo.length = 0;
  }

  async #resolveCore(
    binding: LocalCardManifestBindingV1 | null,
    snapshot: LocalSnapshotV1 | null,
    closure: ProposalCandidate['closure'],
    current = binding === this.#binding && snapshot === this.#snapshot ? this.#replacements.core : null,
    selected?: readonly string[],
    restored: readonly string[] = [],
  ): Promise<WorkshopPreviewReplacementSession['core']> {
    if (binding?.status !== 'exact' || !snapshot) return null;
    if (!this.#readCoreOriginals) return current ?? createLocalPreviewCoreReplacementSource(binding, snapshot);
    // The signed script hash includes initial runtime state. Only a verified
    // original can tell a running script's data change from a code change.
    const targets = new Set(binding.entries
      .filter(entry => entry.kind === 'script' && entry.status === 'modified')
      .map(entry => entry.entryId));
    for (const entryId of restored) targets.add(entryId);
    if (selected?.includes(injectionId)) {
      for (const { target } of injectionReplacements(binding.coreVersion)) targets.add(target.entryId);
    }
    // Only a verified original can tell a historical injection effect from an
    // edit. A Manifest that embeds the original Regex needs no read.
    const manifestEntries = workshopEntriesById(binding.manifest.entries);
    for (const entryId of historicalInjectionCandidates(binding, snapshot)) {
      const entry = manifestEntries.get(entryId);
      if (!(entry?.kind === 'regex' && entry.tavernRegex !== undefined)) targets.add(entryId);
    }
    for (const { target } of snapshot.tavern?.installation?.replacements ?? []) {
      if (isCardOwner(target.packageId)) targets.add(target.entryId);
    }
    for (const { document } of closure?.releases ?? []) {
      for (const { target } of previewReleaseEntries(document).replacements) {
        if (isCardOwner(target.packageId)) targets.add(target.entryId);
      }
    }
    for (const id of current?.verified.keys() ?? []) targets.delete(id);
    if (!targets.size) return current ?? createLocalPreviewCoreReplacementSource(binding, snapshot);
    const read = await this.#readCoreOriginals({
      coreVersion: binding.coreVersion,
      cardManifestHash: binding.cardManifestHash,
      entries: binding.manifest.entries.filter(entry => targets.has(entry.entryId)),
    });
    if (read.status === 'unavailable') {
      return createLocalPreviewCoreReplacementSource(binding, snapshot,
        current?.verified, current?.history, this.#originalsUnavailable(read.error));
    }
    const { originals } = read;
    if (current && !current.unavailable && !originals.size) return current;
    return createLocalPreviewCoreReplacementSource(binding, snapshot,
      current ? new Map([...current.verified, ...originals]) : originals, current?.history);
  }

  /** Unread originals leave the preview usable, so the outage is a fact of the card, not a failed action. */
  #originalsUnavailable(error: CardOriginalsLoadError) {
    return { reason: error.reason, failureId: this.#recordFailure(error, 'preview_card_originals') };
  }

  #recordFailure(error: Error, operation: string): string {
    return this.#reportFailure(error, { subsystem: 'session', operation });
  }

  #rebuildActualStateAndContent(bound?: ReturnType<typeof bindInstalledReplacements>): void {
    const binding = this.#binding;
    const rebuilt = rebuildWorkshopPreviewActualState({
      snapshot: this.#snapshot,
      binding,
      recognition: this.#recognition,
      evidenceClosure: this.#evidenceClosure,
      proposalState: this.#proposalState,
      core: this.#replacements.core,
      bound,
    }, {
      packageContent: this.#packageContent,
      undo: this.#undo,
    });
    this.#proposalState = rebuilt.proposalState;
    this.#replacements = Object.freeze({
      ...this.#replacements,
      installed: rebuilt.installedReplacements,
    });
  }

  #assertCommitFence(
    request: WorkshopPreviewWorkerRequest,
    actionEpoch: number,
    registry: WorkshopPreviewRegistryState | null,
  ): void {
    this.#expiry.expireIfNecessary();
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

  #requireResolver(): LocalPreviewResolverPortV1 {
    if (!this.#resolver) throw new RegistryNotReadyError();
    return this.#resolver;
  }

  #requireWritable(): void {
    this.#expiry.expireIfNecessary();
    if (this.#readOnly) throw new SnapshotReadOnlyError();
  }

  #createViewState(
    checking: boolean,
    outcome: ProposalOutcome | null = null,
  ): WorkshopPreviewWorkerViewState {
    const state = createWorkshopPreviewViewState({
      ...this.#projectionState(),
      registryAttempted: this.#registryAttempted,
      baseline: this.#baseline,
      undoDepth: this.#undo.length,
      lastStableProjection: this.#lastStableProjection,
      originalsUnavailable: this.#replacements.core?.unavailable ?? undefined,
    }, this.#projections, checking, outcome);
    if (!checking) this.#lastStableProjection = state.projection;
    return state;
  }

  /** The Worker state a projection reads, at call time. */
  #projectionState(): WorkshopPreviewProjectionState {
    return {
      registry: this.#registry,
      snapshot: this.#snapshot,
      proposalState: this.#proposalState,
      evidenceClosure: this.#evidenceClosure,
      packageContent: this.#packageContent,
      packageIntents: this.#packageIntentCoordinator.current,
      latestRevision: this.#latestRevision,
      readOnly: this.#readOnly,
      replacements: this.#replacementView,
      binding: this.#binding,
      recognition: this.#recognition,
      reportFailure: this.#reportFailure,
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
    // Success payloads are schema-projected at their respective owners.
    this.#postMessage(response.status === 'success' ? response : encodeWorkshopLocalPreviewDetailResponse(response));
  }

  #emitTavernApply(
    response: WorkshopTavernApplyWorkerResponse,
    transfer: readonly Transferable[] = [],
  ): void {
    if (this.#disposed) return;
    this.#postMessage(
      // The draft and transfer fields were validated separately before transfer.
      response.type === 'apply-plan' ? response : encodeWorkshopTavernApplyWorkerResponse(response),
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
