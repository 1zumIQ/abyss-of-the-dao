import {
  isWorkshopTavernApplyPhaseDismissible,
  workshopTavernImportSettledCodec,
  type WorkshopTavernArtifactTransferV1,
} from '@daoyuan/domain/tavern';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as Result from 'effect/Result';

import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { fork, liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { timerSleep } from '@daoyuan/effect-kit/timers';

import type {
  WorkshopArtifactCapabilityFetch,
  WorkshopPrivateArtifactClient,
} from '@daoyuan/previewer/workshop/client/private-artifact-fetch';
import type {
  WorkshopTavernApplyResultV1,
  WorkshopTavernBridgeClient,
  WorkshopTavernBridgeState,
  WorkshopTavernCapturedSnapshotV1,
  WorkshopTavernPreparedApplyV1,
} from '@daoyuan/previewer/workshop/client/tavern-bridge';
import {
  shouldReportWorkshopTavernActionError,
  type WorkshopTavernAction,
} from '@daoyuan/previewer/workshop/client/tavern-action-error';
import {
  reportWorkshopTavernClientFailure,
  describeWorkshopTavernClientFailure,
  workshopTavernClientFailureHandle,
  workshopTavernStateOutcome,
  type WorkshopLocalPreviewFailureDetails,
  type WorkshopTavernClientFailureOperation,
} from '@daoyuan/previewer/workshop/client/tavern-diagnostics';
import { settleBeforeAbort } from '@daoyuan/previewer/workshop/client/settle-before-abort';
import { loadWorkshopTavernBridge } from '@daoyuan/previewer/workshop/client/tavern-bridge-startup';
import type { WorkshopPreviewSession } from '@daoyuan/previewer/workshop/client/session';
import {
  WorkshopPreviewActionSupersededError,
  WorkshopPreviewWorkerProtocolError,
  WorkshopTavernBridgeActionError,
  WorkshopTavernBridgeTransportError,
  WorkshopTavernSessionTerminatedError,
  type WorkshopTavernTransportDiagnostic,
} from '@daoyuan/previewer/workshop/client/errors';

import { workshopPreviewUiFailureDetails } from './failure-details';

import type {
  WorkshopPreviewInstallationDeletionMode,
  WorkshopPreviewTavernOperation,
  WorkshopPreviewTavernState,
  WorkshopTavernFailure,
} from './WorkshopPreviewContexts';
import {
  WORKSHOP_PREVIEW_UI_ERRORS as UI_ERRORS,
  type WorkshopPreviewFailureUi,
} from './failure-policy';

type TavernFailureOperation = Extract<
  WorkshopTavernClientFailureOperation,
  `tavern_${string}`
>;

const TAVERN_APPLY_PREPARATION_DEADLINE_MS = 240_000;

function tavernPreparationAbortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new WorkshopPreviewActionSupersededError();
}

function settleBeforeTavernPreparationAbort<T>(
  operation: PromiseLike<T>,
  signal: AbortSignal,
): Effect.Effect<T, Error> {
  return settleBeforeAbort(operation, signal, {
    abortReason: tavernPreparationAbortReason,
    failureMessage: 'Workshop Tavern preparation failed',
  });
}

const TAVERN_FAILURE_OPERATIONS: Record<
  WorkshopTavernAction,
  TavernFailureOperation
> = {
  apply: 'tavern_apply_prepared',
  cancel: 'tavern_cancel_prepared',
  capture: 'tavern_capture_snapshot',
  prepare: 'tavern_prepare_apply',
  inspect: 'tavern_inspect_installations',
  'prepare-maintenance': 'tavern_prepare_maintenance',
  'prepare-reset': 'tavern_prepare_reset',
  'apply-maintenance': 'tavern_apply_maintenance',
};

export type WorkshopPreviewArtifactAuthorizationPort = Readonly<{
  require(): Promise<boolean>;
  fetchCapability: WorkshopArtifactCapabilityFetch;
}>;

/** The preview session operations the Tavern workflow reads and writes. */
type WorkshopTavernApplySession = Readonly<{
  getRevision(): number;
  importTavernSnapshot(snapshot: WorkshopTavernCapturedSnapshotV1, onImported?: () => void): Promise<unknown>;
  createTavernApplyPlan: WorkshopPreviewSession['createTavernApplyPlan'];
}>;

/** What the Tavern workflow needs from the preview store that owns its lifetime. */
type WorkshopTavernApplyHost<Session> = Readonly<{
  /** Mounted on an active page; stale work must not publish outside it. */
  isActive(): boolean;
  isDocumentActive(): boolean;
  getSession(): Promise<Session>;
  currentSession(): Session | null;
  isSessionWritable(session: Session): boolean;
  clearActionError(): void;
  reportFailure(error: unknown, operation: string): WorkshopPreviewFailureUi | null;
  publish(state: WorkshopPreviewTavernState): void;
  /** Whether the session is deleting the current card's installation, which a save may retire. */
  installationDeletion(): WorkshopPreviewInstallationDeletionMode | null;
}>;

type StoredPreparation = Readonly<{
  preview: WorkshopTavernPreparedApplyV1;
  baselineEpoch: number;
  sessionRevision: number;
  bridgeReleaseId: string;
  bridgeGeneration: number;
  bridge: WorkshopTavernBridgeClient;
}>;

const UNAVAILABLE_TAVERN_BRIDGE_STATE: WorkshopTavernBridgeState =
  Object.freeze({ status: 'unavailable' });
const IDLE_TAVERN_OPERATION: WorkshopPreviewTavernOperation =
  Object.freeze({ status: 'idle' });
export const INITIAL_TAVERN_STATE: WorkshopPreviewTavernState = Object.freeze({
  bridge: UNAVAILABLE_TAVERN_BRIDGE_STATE,
  operation: IDLE_TAVERN_OPERATION,
  snapshotAvailable: false,
});

/**
 * Owns the Tavern bridge connection and the capture -> prepare -> apply ->
 * cancel workflow. Every step re-checks its generation, the session revision
 * and the bridge identity before it sends or publishes, so a superseded step
 * never reaches Tavern or a newer UI lifetime.
 */
export class WorkshopTavernApplyController<
  Session extends WorkshopTavernApplySession,
> {
  readonly #reportingAvailable: boolean;
  readonly #host: WorkshopTavernApplyHost<Session>;
  readonly #artifactAuthorization: WorkshopPreviewArtifactAuthorizationPort | null;
  #state: WorkshopPreviewTavernState = INITIAL_TAVERN_STATE;
  #generation = 0;
  #snapshotId: string | null = null;
  #baselineEpoch = 0;
  #prepared: StoredPreparation | null = null;
  #activeBridge: WorkshopTavernBridgeClient | null = null;
  #bridgeFiber: Fiber.Fiber<WorkshopTavernBridgeClient, unknown> | null = null;
  #bridgeClient: WorkshopTavernBridgeClient | null = null;
  #disconnectBridge: (() => void) | null = null;
  #unsubscribeBridge: (() => void) | null = null;
  #unsubscribeTerminals: (() => void) | null = null;
  #capture: Fiber.Fiber<boolean> | null = null;
  #artifactAbortController: AbortController | null = null;
  #artifactClient: WorkshopPrivateArtifactClient | null = null;
  readonly #runner: EffectRunner;

  constructor(
    host: WorkshopTavernApplyHost<Session>,
    artifactAuthorization: WorkshopPreviewArtifactAuthorizationPort | null,
    reportingAvailable: boolean,
    runner: EffectRunner = liveRunner,
  ) {
    this.#host = host;
    this.#reportingAvailable = reportingAvailable;
    this.#artifactAuthorization = artifactAuthorization;
    this.#runner = runner;
  }

  /** Milliseconds on the runner's monotonic clock; only differences mean anything. */
  #monotonicNow(): number {
    return Number(this.#runner.runSync(Clock.monotonicTimeNanos)) / 1_000_000;
  }

  /** Supersedes in-flight Tavern work and cancels any prepared apply. */
  invalidate(options: Readonly<{ clearSnapshot: boolean }>): void {
    this.#generation += 1;
    this.#scrubInBackground({
      clearSnapshot: options.clearSnapshot,
      cancelPrepared: true,
    });
  }

  /** A new card replaces the Tavern baseline the next apply would build on. */
  clearSnapshot(): void {
    this.#setSnapshotId(null);
  }

  #publish(change: Partial<WorkshopPreviewTavernState>): void {
    this.#state = Object.freeze({ ...this.#state, ...change });
    this.#host.publish(this.#state);
  }

  activateBridge(
    operation?: WorkshopTavernAction,
  ): Promise<void> {
    return runPromise(this.#activateBridge(operation));
  }

  #activateBridge(
    operation?: WorkshopTavernAction,
  ): Effect.Effect<void, unknown> {
    return Effect.gen({ self: this }, function* () {
      const bridge = yield* this.#getActivatedBridge();
      if (!this.#host.isActive()) return;
      if (
        this.#bridgeClient === bridge
        && this.#disconnectBridge !== null
      ) return;

      this.releaseBridge();
      this.#bridgeClient = bridge;
      try {
        this.#unsubscribeBridge = bridge.subscribe(() => {
          if (this.#bridgeClient !== bridge) return;
          this.#setBridgeState(bridge.getSnapshot());
        });
        // An installation repair rewrote Tavern and the host already
        // discarded its prepared apply, so neither the baseline nor a
        // preparation holds. Clearing locally sends no cancel, which would
        // also retire the repair's fresh inspection handles.
        this.#unsubscribeTerminals = bridge.subscribeMutationTerminals((terminal) => {
          if (this.#bridgeClient !== bridge || terminal.kind !== 'maintenance') return;
          this.#generation += 1;
          this.#scrubInBackground({ clearSnapshot: true, cancelPrepared: false });
        });
        this.#disconnectBridge = bridge.connect();
        this.#setBridgeState(bridge.getSnapshot());
      } catch (error) {
        this.releaseBridge();
        throw error;
      }
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.mapError((error) => (
        operation !== undefined
        && !(error instanceof WorkshopTavernBridgeTransportError)
        && !(error instanceof WorkshopTavernBridgeActionError)
        && !(error instanceof WorkshopTavernSessionTerminatedError)
          ? new WorkshopTavernBridgeTransportError(
            operation,
            'unavailable',
            error,
          )
          : error
      )),
    );
  }

  releaseBridge(): void {
    this.#unsubscribeBridge?.();
    this.#unsubscribeBridge = null;
    this.#unsubscribeTerminals?.();
    this.#unsubscribeTerminals = null;
    this.#disconnectBridge?.();
    this.#disconnectBridge = null;
    this.#bridgeClient = null;
    this.#setBridgeState(UNAVAILABLE_TAVERN_BRIDGE_STATE);
  }

  /** Joins the one bridge load in flight; a failed load is forgotten so the next call retries. */
  #getActivatedBridge(): Effect.Effect<WorkshopTavernBridgeClient, unknown> {
    return Effect.suspend(() => Fiber.join(this.#bridgeFiber ?? this.#forkBridgeLoad()));
  }

  #forkBridgeLoad(): Fiber.Fiber<WorkshopTavernBridgeClient, unknown> {
    const load = Effect.map(
      awaitPort(loadWorkshopTavernBridge()),
      (tavernBridge) => {
        if (this.#host.isDocumentActive()) {
          tavernBridge.activateBrowserWorkshopTavernBridgeForDocument(this.#reportingAvailable);
        }
        return tavernBridge.getBrowserWorkshopTavernBridgeClient(this.#reportingAvailable);
      },
    );
    // Every caller joins the fiber and receives its failure.
    const fiber = fork(load, { onFailure: () => undefined });
    this.#bridgeFiber = fiber;
    fiber.addObserver((exit) => {
      if (Exit.isFailure(exit) && this.#bridgeFiber === fiber) this.#bridgeFiber = null;
    });
    return fiber;
  }

  #setBridgeState(bridge: WorkshopTavernBridgeState): void {
    if (this.#state.bridge === bridge) return;
    this.#publish({ bridge });

    const prepared = this.#prepared;
    if (!prepared || this.#state.operation.status === 'applying') {
      return;
    }
    if (
      bridge.status === 'ready'
      && bridge.releaseId === prepared.bridgeReleaseId
      && bridge.generation === prepared.bridgeGeneration
    ) return;
    this.invalidate({ clearSnapshot: false });
  }

  #setOperation(operation: WorkshopPreviewTavernOperation): void {
    if (this.#state.operation === operation) return;
    this.#publish({ operation });
  }

  #setSnapshotId(snapshotId: string | null): void {
    const available = snapshotId !== null;
    if (
      this.#snapshotId === snapshotId
      && this.#state.snapshotAvailable === available
    ) return;
    this.#baselineEpoch += 1;
    this.#snapshotId = snapshotId;
    this.#publish({ snapshotAvailable: available });
  }

  #invalidatePreparedBaseline(
    prepared: StoredPreparation,
  ): boolean {
    if (
      this.#baselineEpoch !== prepared.baselineEpoch
      || this.#snapshotId !== prepared.preview.snapshotId
    ) return false;
    this.#setSnapshotId(null);
    return true;
  }

  #handleActionFailure(
    error: unknown,
    action: WorkshopTavernAction,
    operation: string,
    tavernGeneration: number,
  ): void {
    const isTavernFailure = error instanceof WorkshopTavernBridgeActionError
      || error instanceof WorkshopTavernBridgeTransportError
      || error instanceof WorkshopTavernSessionTerminatedError;
    let failure: WorkshopTavernFailure | null;
    let diagnostic: WorkshopLocalPreviewFailureDetails | undefined;
    if (isTavernFailure) {
      let failureId: string | null = null;
      if (shouldReportWorkshopTavernActionError(error)) {
        failureId = reportWorkshopTavernClientFailure(
          error,
          TAVERN_FAILURE_OPERATIONS[action],
        );
      }
      failure = { error };
      const outcome = workshopTavernStateOutcome(error);
      const bridgeState = (this.#activeBridge ?? this.#bridgeClient)?.getSnapshot();
      // A reported failure can also be sent on request, under the ID it was reported with.
      const handle = failureId === null ? null : workshopTavernClientFailureHandle(error, TAVERN_FAILURE_OPERATIONS[action]);
      diagnostic = {
        ...describeWorkshopTavernClientFailure(error),
        failureId: handle?.failureId ?? failureId,
        occurredAt: handle?.occurredAt ?? Date.now(),
        upload: handle?.upload ?? null,
        operation: TAVERN_FAILURE_OPERATIONS[action],
        ...(outcome === null ? {} : { outcome }),
        ...(error instanceof WorkshopTavernBridgeActionError ? { hostEvidence: error.evidence } : {}),
        ...(bridgeState?.status === 'ready' ? { hostRelease: bridgeState.releaseId } : {}),
      };
    } else {
      const reported = this.#host.reportFailure(error, operation);
      // Registry availability has its own session-wide notification.
      failure = reported?.target === 'action' ? { message: reported.error.message } : null;
      // Capture, preparation and cancellation never write to Tavern; an
      // apply that failed in this realm states no outcome it cannot know.
      if (reported) {
        diagnostic = {
          ...workshopPreviewUiFailureDetails(reported.error, operation),
          ...(action === 'apply' ? {} : { outcome: 'not-modified' as const }),
        };
      }
    }
    if (
      this.#host.isActive()
      && this.#generation === tavernGeneration
    ) {
      if (failure !== null) {
        this.#setFailure(action, failure, diagnostic);
      } else {
        this.#setOperation(IDLE_TAVERN_OPERATION);
      }
    }
  }

  #setFailure(action: WorkshopTavernAction, failure: WorkshopTavernFailure, diagnostic?: WorkshopLocalPreviewFailureDetails): void {
    this.#setOperation(Object.freeze({ status: 'failed', action, ...failure, ...(diagnostic ? { diagnostic } : {}) }));
  }

  /**
   * Joins the read already in flight, such as the picker's read when its
   * page opens, or reads the current character.
   */
  captureCurrent(): Promise<boolean> {
    const capture = this.#capture;
    return capture ? runPromise(Fiber.join(capture)) : this.capture();
  }

  capture(): Promise<boolean> {
    const currentOperation = this.#state.operation;
    if (
      currentOperation.status === 'capturing'
      || currentOperation.status === 'preparing'
      || currentOperation.status === 'applying'
    ) return Promise.resolve(false);
    const capture = fork(this.#runCapture());
    this.#capture = capture;
    capture.addObserver(() => {
      if (this.#capture === capture) this.#capture = null;
    });
    return runPromise(Fiber.join(capture));
  }

  #runCapture(): Effect.Effect<boolean> {
    return Effect.suspend(() => {
      const currentOperation = this.#state.operation;
      if (
        currentOperation.status === 'capturing'
        || currentOperation.status === 'preparing'
        || currentOperation.status === 'applying'
      ) return Effect.succeed(false);
      const cancellations = this.#scrub({
        // A reread starts a new baseline transaction. Keeping the previous
        // baseline available while that transaction is in flight would allow a
        // failed reread to expose an apply action for state the user explicitly
        // asked us to replace.
        clearSnapshot: true,
        cancelPrepared: true,
      });
      const tavernGeneration = ++this.#generation;
      if (!this.#host.isActive()) return Effect.succeed(false);
      this.#host.clearActionError();
      this.#setOperation(Object.freeze({ status: 'capturing' }));

      return Effect.gen({ self: this }, function* () {
        const [session] = yield* awaitPort(Promise.all([
          this.#host.getSession(),
          this.activateBridge('capture'),
          runPromise(this.#requireCancellations(cancellations)),
        ]));
        const bridge = this.#bridgeClient;
        if (!bridge) return yield* Effect.fail(new WorkshopPreviewActionSupersededError());
        const sessionRevision = session.getRevision();
        this.#assertActionCurrent(
          tavernGeneration,
          session,
          sessionRevision,
        );
        const bridgeState = bridge.getSnapshot();
        if (bridgeState.status !== 'ready') {
          return yield* Effect.fail(new WorkshopTavernBridgeTransportError(
            'capture',
            'unavailable',
          ));
        }
        this.#assertPreSendCurrent(
          tavernGeneration,
          session,
          sessionRevision,
          bridge,
          bridgeState,
        );
        const captured = yield* awaitPort(bridge.captureSnapshot());
        this.#assertPreSendCurrent(
          tavernGeneration,
          session,
          sessionRevision,
          bridge,
          bridgeState,
        );
        const snapshot = Object.freeze({
          snapshotId: captured.snapshotId,
          snapshotBytes: captured.snapshotBytes,
        });
        yield* awaitPort(session.importTavernSnapshot(snapshot));
        this.#assertPreSendCurrent(
          tavernGeneration,
          session,
          null,
          bridge,
          bridgeState,
        );
        this.#setSnapshotId(snapshot.snapshotId);
        this.#setOperation(IDLE_TAVERN_OPERATION);
        return true;
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          this.#handleActionFailure(
            error,
            'capture',
            'capture_tavern_snapshot',
            tavernGeneration,
          );
          return false;
        })),
      );
    });
  }

  prepare():
    Promise<WorkshopTavernPreparedApplyV1 | null> {
    return runPromise(this.#prepare());
  }

  #prepare(): Effect.Effect<WorkshopTavernPreparedApplyV1 | null> {
    return Effect.suspend(() => {
      const currentOperation = this.#state.operation;
      if (
        currentOperation.status === 'capturing'
        || currentOperation.status === 'preparing'
        || currentOperation.status === 'prepared'
        || currentOperation.status === 'applying'
      ) return Effect.succeed(null);
      const cancellations = this.#scrub({
        clearSnapshot: false,
        cancelPrepared: true,
      });
      const tavernGeneration = ++this.#generation;
      const snapshotId = this.#snapshotId;
      if (!snapshotId) {
        this.#setOperation(IDLE_TAVERN_OPERATION);
        if (this.#host.isActive()) {
          this.#setFailure('prepare', { message: UI_ERRORS.checkIncomplete.message });
        }
        return Effect.succeed(null);
      }
      if (!this.#host.isActive()) return Effect.succeed(null);
      this.#host.clearActionError();
      this.#setOperation(Object.freeze({ status: 'preparing' }));
      const controller = new AbortController();
      this.#artifactAbortController = controller;
      const preparationStartedAt = this.#monotonicNow();
      let preparationStage: WorkshopTavernTransportDiagnostic['stage'] = 'session-activation';
      // The deadline aborts the preparation's signal with the stage it stalled in.
      const preparationDeadline = fork(timerSleep(TAVERN_APPLY_PREPARATION_DEADLINE_MS).pipe(
        Effect.andThen(Effect.sync(() => {
          controller.abort(new WorkshopTavernBridgeTransportError(
            'prepare',
            'timeout',
            undefined,
            {
              stage: preparationStage,
              durationMs: Math.max(0, Math.round(this.#monotonicNow() - preparationStartedAt)),
              budgetMs: TAVERN_APPLY_PREPARATION_DEADLINE_MS,
            },
          ));
        })),
        Effect.withSpan('previewer.tavern-prepare-deadline'),
      ), { runner: this.#runner });
      const signal = controller.signal;
      let bridge: WorkshopTavernBridgeClient | null = null;
      return Effect.gen({ self: this }, function* () {
        const [
          session,
          ,
          { createWorkshopTavernApplyPreparation, downloadWorkshopArtifacts },
        ] = yield* settleBeforeTavernPreparationAbort(Promise.all([
          this.#host.getSession(),
          this.activateBridge('prepare'),
          import('@daoyuan/previewer/workshop/client/tavern-apply-client'),
          runPromise(this.#requireCancellations(cancellations)),
        ]), signal);
        const sessionRevision = session.getRevision();
        this.#assertActionCurrent(
          tavernGeneration,
          session,
          sessionRevision,
        );
        bridge = this.#bridgeClient;
        if (!bridge) return yield* Effect.fail(new WorkshopPreviewActionSupersededError());
        this.#activeBridge = bridge;
        const bridgeState = bridge.getSnapshot();
        if (bridgeState.status !== 'ready') {
          return yield* Effect.fail(new WorkshopTavernBridgeTransportError(
            'prepare',
            'unavailable',
          ));
        }
        this.#assertPreSendCurrent(
          tavernGeneration,
          session,
          sessionRevision,
          bridge,
          bridgeState,
        );
        preparationStage = 'plan-generation';
        const deletion = this.#host.installationDeletion();
        const draft = yield* settleBeforeTavernPreparationAbort(
          session.createTavernApplyPlan(snapshotId, deletion ? { retire: true } : {}),
          signal,
        );
        this.#assertPreSendCurrent(
          tavernGeneration,
          session,
          sessionRevision,
          bridge,
          bridgeState,
        );
        const preparation = createWorkshopTavernApplyPreparation(draft);
        let artifactClient: WorkshopPrivateArtifactClient | null = null;
        if (preparation.downloads.length > 0) {
          const artifactAuthorization = this.#artifactAuthorization;
          if (!artifactAuthorization) {
            this.#setOperation(IDLE_TAVERN_OPERATION);
            return null;
          }
          preparationStage = 'authorization';
          const authorized = yield* settleBeforeTavernPreparationAbort(
            artifactAuthorization.require(),
            signal,
          );
          this.#assertPreSendCurrent(
            tavernGeneration,
            session,
            sessionRevision,
            bridge,
            bridgeState,
          );
          if (!authorized) {
            this.#setOperation(IDLE_TAVERN_OPERATION);
            return null;
          }
          preparationStage = 'artifact-download';
          const { createWorkshopPrivateArtifactClient } =
            yield* settleBeforeTavernPreparationAbort(
              import('@daoyuan/previewer/workshop/client/private-artifact-fetch'),
              signal,
            );
          this.#assertPreSendCurrent(
            tavernGeneration,
            session,
            sessionRevision,
            bridge,
            bridgeState,
          );
          artifactClient = this.#artifactClient;
          if (!artifactClient) {
            artifactClient = createWorkshopPrivateArtifactClient({
              fetchCapability: artifactAuthorization.fetchCapability,
              runner: this.#runner,
            });
            this.#artifactClient = artifactClient;
          }
        }
        this.#assertPreSendCurrent(
          tavernGeneration,
          session,
          sessionRevision,
          bridge,
          bridgeState,
        );
        const downloadClient = artifactClient;
        const downloadBridge = bridge;
        // pMap's signal contract rejects with `signal.reason`, which the
        // documented embed browser baseline (Chrome 111+/Safari 16.4+) provides.
        const artifacts: WorkshopTavernArtifactTransferV1[] = yield* settleBeforeTavernPreparationAbort(downloadWorkshopArtifacts(
          preparation.downloads,
          (download) => runPromise(Effect.gen({ self: this }, function* () {
            if (!downloadClient) {
              return yield* Effect.fail(new WorkshopPreviewWorkerProtocolError());
            }
            const artifact = yield* awaitPort(downloadClient.download({
              ...download,
              signal,
            }));
            this.#assertPreSendCurrent(
              tavernGeneration,
              session,
              sessionRevision,
              downloadBridge,
              bridgeState,
            );
            return artifact;
          })),
          signal,
        ), signal).pipe(
          // pMap abandons already-started downloads on the first failure; abort
          // the shared signal so they stop instead of finishing discarded. They
          // are cancelled, not failed: the reason only refers to the failure, so
          // their own failure handling can never annotate or report it.
          Effect.tapError((error) => Effect.sync(() => {
            controller.abort(new WorkshopPreviewActionSupersededError({ cause: error }));
          })),
        );
        preparationStage = 'controller-prepare';
        const preview = yield* settleBeforeTavernPreparationAbort(
          bridge.prepareApply(
            preparation.plan,
            preparation.copyRegistrySnapshot,
            artifacts,
            preparation.historicalDocuments,
          ),
          signal,
        );
        this.#assertPreSendCurrent(
          tavernGeneration,
          session,
          sessionRevision,
          bridge,
          bridgeState,
        );
        if (preview.snapshotId !== snapshotId) {
          return yield* Effect.fail(new WorkshopPreviewWorkerProtocolError());
        }
        this.#prepared = Object.freeze({
          preview,
          baselineEpoch: this.#baselineEpoch,
          sessionRevision,
          bridgeReleaseId: bridgeState.releaseId,
          bridgeGeneration: bridgeState.generation,
          bridge,
        });
        const { retirement } = preparation;
        this.#setOperation(Object.freeze({
          status: 'prepared',
          preview,
          ...(deletion && retirement && {
            retirement: Object.freeze({ ...retirement, worldbookName: deletion.worldbookName }),
          }),
        }));
        return preview;
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          if (bridge) {
            const prepared = bridge;
            // The preparation's own failure is handled below; cancelling its
            // half-prepared apply is best-effort cleanup that must not replace
            // that failure.
            fork(Effect.ignore(portStep(() => prepared.cancelPrepared())));
          }
          this.#handleActionFailure(
            error,
            'prepare',
            'prepare_tavern_apply',
            tavernGeneration,
          );
          return null;
        })),
        Effect.ensuring(Effect.sync(() => {
          preparationDeadline.interruptUnsafe();
          if (this.#artifactAbortController === controller) {
            this.#artifactAbortController = null;
          }
          if (this.#activeBridge === bridge) {
            this.#activeBridge = null;
          }
        })),
      );
    });
  }

  apply(previewId: string): Promise<boolean> {
    return runPromise(this.#apply(previewId));
  }

  #apply(previewId: string): Effect.Effect<boolean> {
    return Effect.suspend(() => {
      const operation = this.#state.operation;
      if (
        operation.status !== 'prepared'
        || operation.preview.previewId !== previewId
      ) return Effect.succeed(false);
      const tavernGeneration = ++this.#generation;
      const prepared = this.#prepared;
      const session = this.#host.currentSession();
      if (
        !prepared
        || !session
        || prepared.preview.previewId !== previewId
        || session.getRevision() !== prepared.sessionRevision
        || !this.#host.isSessionWritable(session)
        || !this.#host.isActive()
      ) {
        this.#scrubInBackground({
          clearSnapshot: false,
          cancelPrepared: true,
        });
        if (this.#host.isActive()) {
          this.#setFailure('apply', { message: UI_ERRORS.checkIncomplete.message });
        }
        return Effect.succeed(false);
      }
      this.#host.clearActionError();
      const bridge = prepared.bridge;
      this.#activeBridge = bridge;
      this.#setOperation(Object.freeze({
        status: 'applying',
        preview: prepared.preview,
        state: null,
      }));
      // The terminal ACK must remain immediate, independently of Worker import.
      let completion: MessagePort | undefined;
      const finishImport = () => {
        if (!completion) return;
        completion.postMessage(workshopTavernImportSettledCodec.encode({ type: 'import-settled' }));
        completion.close();
        completion = undefined;
      };
      return Effect.gen({ self: this }, function* () {
        const bridgeState = bridge.getSnapshot();
        const applied = yield* Effect.result(Effect.gen({ self: this }, function* () {
          if (
            bridgeState.status !== 'ready'
            || bridgeState.releaseId !== prepared.bridgeReleaseId
            || bridgeState.generation !== prepared.bridgeGeneration
          ) {
            return yield* Effect.fail(new WorkshopTavernBridgeTransportError(
              'apply',
              'unavailable',
            ));
          }
          this.#assertPreSendCurrent(
            tavernGeneration,
            session,
            prepared.sessionRevision,
            bridge,
            bridgeState,
            prepared,
          );
          return yield* awaitPort(bridge.applyPrepared(
            previewId,
            (state) => {
              try {
                this.#assertPreSendCurrent(
                  tavernGeneration,
                  session,
                  prepared.sessionRevision,
                  bridge,
                  bridgeState,
                  prepared,
                );
                this.#setOperation(Object.freeze({
                  status: 'applying',
                  preview: prepared.preview,
                  state,
                }));
              // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- a stale apply fails its currency check here and must not publish progress into a new UI lifetime
              } catch {}
            },
            () => {
              const channel = new MessageChannel();
              completion = channel.port1;
              return channel.port2;
            },
          ));
        }).pipe(Effect.catchDefect(Effect.fail)));
        if (Result.isFailure(applied)) {
          const error = applied.failure;
          if (this.#prepared === prepared) {
            this.#prepared = null;
          }
          // The apply's own failure is handled below; cancelling the prepared
          // apply is best-effort cleanup that must not replace that failure.
          fork(Effect.ignore(portStep(() => bridge.cancelPrepared())));
          this.#invalidatePreparedBaseline(prepared);
          this.#handleActionFailure(
            error,
            'apply',
            'apply_tavern_prepared',
            tavernGeneration,
          );
          return false;
        }
        const result: WorkshopTavernApplyResultV1 = applied.success;

        const refreshed = yield* Effect.result(Effect.gen({ self: this }, function* () {
          this.#assertActionCurrent(
            tavernGeneration,
            session,
            prepared.sessionRevision,
            prepared,
          );
          if (result.sourceSnapshotId !== prepared.preview.snapshotId) {
            return yield* Effect.fail(new WorkshopPreviewWorkerProtocolError());
          }
          yield* awaitPort(session.importTavernSnapshot(Object.freeze({
            snapshotId: result.snapshotId,
            snapshotBytes: result.snapshotBytes,
          }), finishImport));
          this.#assertActionCurrent(
            tavernGeneration,
            session,
            null,
            prepared,
          );
        }).pipe(Effect.catchDefect(Effect.fail)));
        if (Result.isFailure(refreshed)) {
          this.#handleAppliedBaselineFailure(
            refreshed.failure,
            tavernGeneration,
            session,
            prepared,
          );
          return true;
        }
        this.#prepared = null;
        this.#setSnapshotId(result.snapshotId);
        this.#setOperation(IDLE_TAVERN_OPERATION);
        return true;
      }).pipe(
        // An unexpected defect still releases the active bridge below.
        Effect.ensuring(Effect.sync(() => {
          // Covers an early rejection or a failed import. Never close the
          // transferred peer here: doing so can drop WebKit's queued message.
          finishImport();
          if (this.#activeBridge === bridge) {
            this.#activeBridge = null;
          }
        })),
      );
    });
  }

  #handleAppliedBaselineFailure(
    error: unknown,
    tavernGeneration: number,
    session: Session,
    prepared: StoredPreparation,
  ): void {
    if (this.#prepared === prepared) this.#prepared = null;
    if (this.#generation === tavernGeneration) {
      this.#setOperation(IDLE_TAVERN_OPERATION);
    }
    const failure = this.#host.reportFailure(
      error,
      'refresh_applied_tavern_snapshot',
    );
    if (
      !this.#host.isActive()
      || this.#host.currentSession() !== session
    ) return;
    if (!this.#invalidatePreparedBaseline(prepared)) return;
    // Tavern confirmed the apply; only loading its resulting state failed.
    this.#setFailure('apply', { message: UI_ERRORS.tavernBaselineRefreshRequired.message }, {
      ...(failure
        ? workshopPreviewUiFailureDetails(failure.error, 'refresh_applied_tavern_snapshot')
        : { operation: 'refresh_applied_tavern_snapshot' }),
      outcome: 'written',
    });
  }

  cancel(): Promise<void> {
    return runPromise(Effect.suspend(() => {
      const operation = this.#state.operation;
      const cancellable = operation.status === 'prepared'
        || (
          operation.status === 'applying'
          && (
            operation.state === null
            || isWorkshopTavernApplyPhaseDismissible(operation.state.state)
          )
        );
      if (!cancellable) return Effect.void;
      const tavernGeneration = ++this.#generation;
      const cancellations = this.#scrub({
        clearSnapshot: false,
        cancelPrepared: true,
      });
      return this.#requireCancellations(cancellations).pipe(
        Effect.catch((error) => Effect.sync(() => {
          this.#handleActionFailure(
            error,
            'cancel',
            'cancel_tavern_prepared',
            tavernGeneration,
          );
        })),
      );
    }));
  }

  #requireCancellations(
    cancellations: readonly Promise<void>[],
  ): Effect.Effect<void, unknown> {
    return Effect.flatMap(awaitPort(Promise.allSettled(cancellations)), (settled) => {
      const failure = settled.find(
        (result): result is PromiseRejectedResult => result.status === 'rejected',
      );
      return failure ? Effect.fail(failure.reason) : Effect.void;
    });
  }

  #scrub(options: Readonly<{
    clearSnapshot: boolean;
    cancelPrepared: boolean;
  }>): readonly Promise<void>[] {
    this.#artifactAbortController?.abort(
      new WorkshopPreviewActionSupersededError(),
    );
    this.#artifactAbortController = null;
    const bridges = new Set<WorkshopTavernBridgeClient>();
    if (options.cancelPrepared) {
      if (this.#activeBridge) bridges.add(this.#activeBridge);
      if (this.#prepared) bridges.add(this.#prepared.bridge);
    }
    this.#activeBridge = null;
    this.#prepared = null;
    this.#setOperation(IDLE_TAVERN_OPERATION);
    if (options.clearSnapshot) this.#setSnapshotId(null);
    return [...bridges].map((bridge) => bridge.cancelPrepared());
  }

  #scrubInBackground(options: Readonly<{
    clearSnapshot: boolean;
    cancelPrepared: boolean;
  }>): void {
    void Promise.allSettled(this.#scrub(options));
  }

  invalidateForPreviewAction(): void {
    if (this.#state.operation.status === 'applying') return;
    this.invalidate({ clearSnapshot: false });
  }

  #assertActionCurrent(
    generation: number,
    session: Session,
    sessionRevision: number | null,
    expectedPrepared?: StoredPreparation,
  ): void {
    if (
      !this.#host.isActive()
      || this.#generation !== generation
      || this.#host.currentSession() !== session
      || (sessionRevision !== null && session.getRevision() !== sessionRevision)
      || !this.#host.isSessionWritable(session)
      || (expectedPrepared && this.#prepared !== expectedPrepared)
    ) {
      throw new WorkshopPreviewActionSupersededError();
    }
  }

  #assertPreSendCurrent(
    generation: number,
    session: Session,
    sessionRevision: number | null,
    bridge: WorkshopTavernBridgeClient,
    expectedBridge: Readonly<{
      status: 'ready';
      releaseId: string;
      generation: number;
    }>,
    expectedPrepared?: StoredPreparation,
  ): void {
    this.#assertActionCurrent(
      generation,
      session,
      sessionRevision,
      expectedPrepared,
    );
    const currentBridge = bridge.getSnapshot();
    if (
      currentBridge.status !== 'ready'
      || currentBridge.releaseId !== expectedBridge.releaseId
      || currentBridge.generation !== expectedBridge.generation
    ) {
      throw new WorkshopPreviewActionSupersededError();
    }
  }
}
