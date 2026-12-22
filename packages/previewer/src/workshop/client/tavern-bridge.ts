'use client';

import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_HANDSHAKE_TIMEOUT_MS,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_OPERATION_TIMEOUT_MS,
  WORKSHOP_TAVERN_STARTUP_TIMEOUT_MS,
  workshopTavernConnectionRequestCodec,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageCodec,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernApplyPhaseV1,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernHistoricalDocuments,
  type WorkshopTavernHostMessage,
  type WorkshopTavernInstallationInspectionV1,
  type WorkshopTavernMaintenanceRepairV1,
  type WorkshopTavernMaintenanceSummaryV1,
  type WorkshopTavernRegistrySnapshotTransferV1,
  type WorkshopTavernGlobalResetSummaryV1,
} from '@daoyuan/domain/tavern';
import {
  WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE,
  workshopTavernReportingMessageCodec,
} from '@daoyuan/domain/tavern/reporting';
import type { EmbedTheme } from '@daoyuan/embed/protocol/theme';

import * as Clock from 'effect/Clock';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import type * as Fiber from 'effect/Fiber';

import { reportDefect } from '@daoyuan/effect-kit/defect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { fork, liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { timerSleep } from '@daoyuan/effect-kit/timers';
import {
  WorkshopTavernBridgeActionError,
  WorkshopTavernBridgeTransportError,
  WorkshopTavernSessionTerminatedError,
  isWorkshopTavernMutationOperation,
  type WorkshopTavernBridgeOperation,
} from './errors';
import {
  reportWorkshopTavernClientFailure,
  WorkshopTavernClientRuntimeError,
  type WorkshopTavernClientFailureOperation,
} from './tavern-diagnostics';
import {
  readErrorReportingPreference,
  subscribeErrorReportingPreference,
} from '@daoyuan/monitoring/error-reporting-preference';

export type WorkshopTavernBridgeState =
  | Readonly<{ status: 'unavailable' | 'connecting' }>
  | Readonly<{
    status: 'ready';
    releaseId: string;
    generation: number;
    dismissible: boolean;
    theme?: EmbedTheme;
    /**
     * Present only when the connected host announced installation
     * maintenance; the frame never sends maintenance commands otherwise.
     */
    installationMaintenance?: true;
    /** Present only when the host announced the independent current-card reset. */
    installationReset?: true;
    installationGlobalReset?: true;
  }>
  | Readonly<{
    status: 'failed';
    reason: 'controller-incompatible';
  }>
  | Readonly<{
    status: 'invalidated';
    reason:
      | 'apply-outcome-unknown'
      | 'character-changed'
      | 'closed'
      | 'reloaded'
      | 'protocol';
    dismissible: boolean;
  }>;

export type WorkshopTavernBridgeClient = Readonly<{
  connect(): () => void;
  getSnapshot(): WorkshopTavernBridgeState;
  getServerSnapshot(): WorkshopTavernBridgeState;
  subscribe(listener: () => void): () => void;
  captureSnapshot(): Promise<WorkshopTavernCapturedSnapshotV1>;
  prepareApply(
    plan: WorkshopTavernApplyPlan,
    copyRegistrySnapshot: () => WorkshopTavernRegistrySnapshotTransferV1,
    artifacts: readonly WorkshopTavernArtifactTransferV1[],
    historicalDocuments?: WorkshopTavernHistoricalDocuments,
    /** Receives the action's ID once it is sent, so a caller's own deadline can name it. */
    onAction?: (actionId: string) => void,
  ): Promise<WorkshopTavernPreparedApplyV1>;
  applyPrepared(
    previewId: string,
    onState?: (state: WorkshopTavernApplyStateV1) => void,
    openImportPort?: () => MessagePort,
  ): Promise<WorkshopTavernApplyResultV1>;
  cancelPrepared(): Promise<void>;
  /** Rejects with an `unsupported` transport failure unless the host announced maintenance. */
  inspectInstallations(): Promise<WorkshopTavernInstallationInspectionV1>;
  prepareMaintenance(
    inspectionId: string,
    repairs: readonly WorkshopTavernMaintenanceRepairV1[],
  ): Promise<WorkshopTavernPreparedMaintenanceV1>;
  prepareReset(
    inspectionId: string,
    manifest?: unknown,
  ): Promise<WorkshopTavernPreparedResetV1>;
  prepareGlobalReset(): Promise<WorkshopTavernPreparedGlobalResetV1>;
  applyMaintenance(
    previewId: string,
    planHash: string,
    onState?: (state: WorkshopTavernApplyStateV1) => void,
  ): Promise<WorkshopTavernMaintenanceResultV1>;
  /**
   * Every settled mutation terminal, whoever sent the mutation. The host
   * discards prepared applies, prepared repairs and inspection handles on
   * any mutation terminal, so each feature drops what it prepared.
   */
  subscribeMutationTerminals(
    listener: (terminal: WorkshopTavernMutationTerminal) => void,
  ): () => void;
  /** An accepted host cancel clears prepared applies, prepared repairs and inspection handles. */
  subscribeCancellations(listener: () => void): () => void;
  dismissModal(): void;
}>;

export type WorkshopTavernPreparedMaintenanceV1 = Readonly<{
  inspectionId: string;
  previewId: string;
  planHash: string;
  summary: WorkshopTavernMaintenanceSummaryV1;
}>;

export type WorkshopTavernPreparedResetV1 = Readonly<{
  inspectionId: string;
  previewId: string;
  planHash: string;
  summary: import('@daoyuan/domain/tavern').WorkshopTavernResetSummaryV1;
}>;
export type WorkshopTavernPreparedGlobalResetV1 = Readonly<{
  previewId: string;
  planHash: string;
  summary: WorkshopTavernGlobalResetSummaryV1;
}>;

export type WorkshopTavernMaintenanceResultV1 = Readonly<{
  previewId: string;
  /** The verifying inspection; its handles stay valid for the next repair. */
  inspection: WorkshopTavernInstallationInspectionV1;
}>;

/** `unknown`: no terminal arrived, so the mutation may or may not have written. */
export type WorkshopTavernMutationTerminal = Readonly<{
  kind: 'apply' | 'maintenance';
  outcome: 'result' | 'failure' | 'unknown';
}>;

export type WorkshopTavernCapturedSnapshotV1 = Readonly<{
  snapshotId: string;
  snapshotBytes: Uint8Array;
}>;

export type WorkshopTavernPreparedApplyV1 = Readonly<{
  snapshotId: string;
  previewId: string;
  planHash: string;
}>;

export type WorkshopTavernApplyStateV1 = Readonly<{
  state: WorkshopTavernApplyPhaseV1;
}>;

export type WorkshopTavernApplyResultV1 = Readonly<{
  sourceSnapshotId: string;
  snapshotId: string;
  snapshotBytes: Uint8Array;
  partial: false;
}>;

type WorkshopTavernWindowPort = Pick<
  Window,
  'addEventListener' | 'removeEventListener' | 'location' | 'parent'
>;

type Connection = {
  attemptId: string;
  channelId: string;
  sessionNonce: string;
  terminalActionId: string | null;
  port: MessagePort;
  ready: boolean;
  /** The Scripts release the host announced in its ready message. */
  releaseId?: string;
};

type ModalControl = Readonly<{
  attemptId: string;
  channelId: string;
  sessionNonce: string;
  dismissible: boolean;
}>;

type PendingActionBase = {
  timer: Fiber.Fiber<void> | null;
  /** What the caller awaits; work that must follow its settlement waits for it. */
  outcome?: Promise<unknown>;
  reject(error: Error): void;
};

type PendingAction =
  | (PendingActionBase & Readonly<{
    kind: 'capture';
    resolve(snapshot: WorkshopTavernCapturedSnapshotV1): void;
  }>)
  | (PendingActionBase & Readonly<{
    kind: 'prepare';
    resolve(prepared: WorkshopTavernPreparedApplyV1): void;
  }>)
  | (PendingActionBase & {
    kind: 'apply';
    resolve(result: WorkshopTavernApplyResultV1): void;
    onState?: (state: WorkshopTavernApplyStateV1) => void;
    admitted: boolean;
    terminal?: ConsumedApplyTerminal;
  })
  | (PendingActionBase & Readonly<{
    kind: 'cancel';
    resolve(): void;
  }>)
  | (PendingActionBase & Readonly<{
    kind: 'inspect';
    resolve(inspection: WorkshopTavernInstallationInspectionV1): void;
  }>)
  | (PendingActionBase & Readonly<{
    kind: 'prepare-maintenance';
    resolve(prepared: WorkshopTavernPreparedMaintenanceV1): void;
  }>)
  | (PendingActionBase & Readonly<{
    kind: 'prepare-reset';
    resolve(prepared: WorkshopTavernPreparedResetV1): void;
  }>)
  | (PendingActionBase & Readonly<{
    kind: 'prepare-global-reset';
    resolve(prepared: WorkshopTavernPreparedGlobalResetV1): void;
  }>)
  | (PendingActionBase & {
    kind: 'apply-maintenance';
    resolve(result: WorkshopTavernMaintenanceResultV1): void;
    onState?: (state: WorkshopTavernApplyStateV1) => void;
    admitted: boolean;
    terminal?: ConsumedApplyTerminal;
  });

type MutationPendingAction = Extract<PendingAction, { kind: 'apply' | 'apply-maintenance' }>;

function isMutationPending(
  pending: PendingAction | undefined,
): pending is MutationPendingAction {
  return pending !== undefined && isWorkshopTavernMutationOperation(pending.kind);
}

function mutationTerminalKind(pending: MutationPendingAction): WorkshopTavernMutationTerminal['kind'] {
  return pending.kind === 'apply' ? 'apply' : 'maintenance';
}

type DeferredSessionInvalidation = Readonly<{
  actionId: string;
  reason: 'character-changed' | 'closed' | 'reloaded';
  dismissible: boolean;
}>;

type ActionDelivery = Readonly<{
  message: ReturnType<typeof workshopTavernFrameMessageCodec.encode>;
  transfer?: Transferable[];
  onNotDelivered?: () => void;
}>;

/**
 * A mutation terminal the frame no longer waits for: one it received, or one
 * whose caller it already settled as possibly written. The host keeps its
 * writer latch until that terminal is acknowledged, so a replay of it is
 * acknowledged again without settling the caller twice.
 */
type ConsumedApplyTerminal = Readonly<{
  actionId: string;
  channelId: string;
  sessionNonce: string;
}>;

function isMutationTerminalMessage(message: WorkshopTavernHostMessage): boolean {
  return message.type === 'result'
    || message.type === 'maintenance-result'
    || message.type === 'failure';
}

const UNAVAILABLE_STATE: WorkshopTavernBridgeState =
  Object.freeze({ status: 'unavailable' });
const CONNECTING_STATE: WorkshopTavernBridgeState =
  Object.freeze({ status: 'connecting' });

/** Every host version names its source, so an unsupported version still counts as the host's. */
function namesWorkshopHost(message: unknown): boolean {
  if (typeof message !== 'object' || message === null || !('data' in message)) return false;
  const { data } = message;
  return typeof data === 'object' && data !== null
    && 'source' in data && data.source === WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE;
}

function randomBridgeId(prefix: 'action' | 'document'): string {
  const bytes = new Uint8Array(18);
  globalThis.crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The bridge's deadlines run on the runner's clock, one fiber per deadline,
 * so a test clock moves them all. Interrupting the fiber cancels the deadline.
 */
function bridgeClock(runner: EffectRunner): Readonly<{
  now(): number;
  deadline(delayMs: number, action: () => void): Fiber.Fiber<void>;
}> {
  return {
    now: () => Number(runner.runSync(Clock.monotonicTimeNanos)) / 1_000_000,
    deadline: (delayMs, action) => fork(
      Effect.andThen(timerSleep(delayMs), Effect.sync(action)),
      { runner },
    ),
  };
}

export function createWorkshopTavernBridgeClient(options: Readonly<{
  targetWindow: WorkshopTavernWindowPort;
  reportingAvailable: boolean;
  createActionId?: () => string;
  /** Runs the bridge's deadlines; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>): WorkshopTavernBridgeClient {
  const createActionId = options.createActionId ?? (() => randomBridgeId('action'));
  const documentId = randomBridgeId('document');
  const timers = bridgeClock(options.runner ?? liveRunner);
  const listeners = new Set<() => void>();
  const terminalListeners = new Set<(terminal: WorkshopTavernMutationTerminal) => void>();
  const cancellationListeners = new Set<() => void>();
  const pendingActions = new Map<string, PendingAction>();
  let leases = 0;
  let state = UNAVAILABLE_STATE;
  let connection: Connection | null = null;
  let connectionTimer: Fiber.Fiber<void> | null = null;
  let connectionDeadlinePhase: 'initial-offer' | 'terminal-recovery' | null = null;
  let parentOrigin: string | null = null;
  let applyOutcomeUnknown = false;
  let modalControl: ModalControl | null = null;
  let connectionFailureReported = false;
  let deferredInvalidation: DeferredSessionInvalidation | null = null;
  let consumedApplyTerminal: ConsumedApplyTerminal | null = null;
  let stopReportingPreferenceSubscription: (() => void) | null = null;
  let reportingConsentSent: Readonly<{ attemptId: string; enabled: boolean }> | null = null;
  // A terminal-ready recovery carries no capabilities; it reconnects the same
  // host, which keeps the capability its ready announced.
  let installationMaintenance = false;
  let installationReset = false;
  let installationGlobalReset = false;

  function notifyMutationTerminal(terminal: WorkshopTavernMutationTerminal): void {
    for (const listener of [...terminalListeners]) {
      try {
        listener(terminal);
      } catch (error) {
        // A feature's cleanup must not interrupt the terminal acknowledgement;
        // its failure is a bug, raised to the page's uncaught-error reporter.
        reportDefect(error);
      }
    }
  }

  function notifyCancellation(): void {
    for (const listener of [...cancellationListeners]) {
      try {
        listener();
      } catch (error) {
        // Other subscribers still need to discard their expired handles; the
        // failure is a bug, raised to the page's uncaught-error reporter.
        reportDefect(error);
      }
    }
  }

  function sendReportingConsent(enabled: boolean): void {
    const active = connection;
    if (!active?.ready || parentOrigin === null) return;
    if (
      reportingConsentSent?.attemptId === active.attemptId
      && reportingConsentSent.enabled === enabled
    ) return;
    if (!enabled && reportingConsentSent?.attemptId !== active.attemptId) return;
    try {
      options.targetWindow.parent.postMessage(
        workshopTavernReportingMessageCodec.encode({
          source: WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE,
          type: 'consent',
          connectionActionId: active.attemptId,
          channelId: active.channelId,
          sessionNonce: active.sessionNonce,
          enabled,
        }),
        parentOrigin === 'null' ? '*' : parentOrigin,
      );
      reportingConsentSent = { attemptId: active.attemptId, enabled };
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- optional reporting consent must not break the Tavern business connection; an unsent consent leaves host reporting off
    } catch {}
  }

  function synchronizeReportingConsent(): void {
    sendReportingConsent(options.reportingAvailable && readErrorReportingPreference().enabled);
  }

  function publish(next: WorkshopTavernBridgeState): void {
    if (
      state.status === next.status
      && (
        state.status !== 'ready'
        || next.status !== 'ready'
        || (
          state.releaseId === next.releaseId
          && state.generation === next.generation
          && state.dismissible === next.dismissible
          && state.theme === next.theme
          && state.installationMaintenance === next.installationMaintenance
          && state.installationReset === next.installationReset
          && state.installationGlobalReset === next.installationGlobalReset
        )
      )
      && (
        state.status !== 'invalidated'
        || next.status !== 'invalidated'
        || (
          state.reason === next.reason
          && state.dismissible === next.dismissible
        )
      )
      && (
        state.status !== 'failed'
        || next.status !== 'failed'
        || state.reason === next.reason
      )
    ) {
      return;
    }
    state = Object.freeze(next);
    for (const listener of listeners) listener();
  }

  function cancelPendingDeadline(pending: PendingAction): void {
    if (pending.timer === null) return;
    pending.timer.interruptUnsafe();
    pending.timer = null;
  }

  function takePending(
    actionId: string,
    expected: PendingAction,
  ): PendingAction | null {
    if (pendingActions.get(actionId) !== expected) return null;
    pendingActions.delete(actionId);
    cancelPendingDeadline(expected);
    return expected;
  }

  /**
   * Runs `action` once the caller of a settled action has seen its outcome,
   * or after the current task's microtasks when no caller waits.
   */
  function afterCallerSettles(outcome: Promise<unknown> | undefined, action: () => void): void {
    if (outcome === undefined) {
      queueMicrotask(action);
      return;
    }
    // The outcome's own failure is the caller's; only its settlement matters here.
    fork(Effect.andThen(Effect.exit(awaitPort(outcome)), Effect.sync(action)));
  }

  function finishDeferredInvalidation(actionId: string, outcome: Promise<unknown> | undefined): void {
    const invalidation = deferredInvalidation;
    if (invalidation?.actionId !== actionId) return;
    afterCallerSettles(outcome, () => {
      if (deferredInvalidation !== invalidation) return;
      deferredInvalidation = null;
      closeConnection({
        status: 'invalidated',
        reason: invalidation.reason,
        dismissible: modalControl?.dismissible ?? invalidation.dismissible,
      });
    });
  }

  function settlePending(
    actionId: string,
    expected: PendingAction,
    settle: (pending: PendingAction) => void,
  ): boolean {
    const pending = takePending(actionId, expected);
    if (!pending) return false;
    settle(pending);
    return true;
  }

  /**
   * A mutation settled here without its terminal may still be writing; the
   * host releases its writer only after that terminal's ACK, which may now
   * arrive after this frame stopped waiting.
   */
  function retainUnreceivedTerminal(pending: PendingAction): void {
    if (isMutationPending(pending) && pending.terminal) {
      consumedApplyTerminal = pending.terminal;
    }
  }

  function rejectPending(): void {
    deferredInvalidation = null;
    for (const [actionId, pending] of [...pendingActions]) {
      const settled = settlePending(actionId, pending, (current) => {
        // A pending apply may already have written to Tavern.
        current.reject(new WorkshopTavernSessionTerminatedError({
          interruptedOperation: current.kind,
          actionId,
          hostRelease: connection?.releaseId,
        }));
      });
      if (settled) retainUnreceivedTerminal(pending);
    }
  }

  function cancelConnectionDeadline(): void {
    connectionDeadlinePhase = null;
    if (connectionTimer === null) return;
    connectionTimer.interruptUnsafe();
    connectionTimer = null;
  }

  function discardAttempt(): void {
    connection?.port.close();
    connection = null;
    reportingConsentSent = null;
  }

  function closeConnection(
    next: WorkshopTavernBridgeState = UNAVAILABLE_STATE,
  ): void {
    sendReportingConsent(false);
    cancelConnectionDeadline();
    rejectPending();
    discardAttempt();
    publish(next);
  }

  function actionConnection(): Connection | null {
    const active = connection;
    if (
      !active
      || !active.ready
      // A terminal-only recovery port resumes no business capability.
      || active.terminalActionId !== null
      || state.status !== 'ready'
      || deferredInvalidation !== null
    ) {
      return null;
    }
    return active;
  }

  function onActionDeadline(
    actionId: string,
    pending: PendingAction,
    startedAt: number,
  ): void {
    if (isMutationPending(pending)) {
      invalidateUnknownApply(actionId);
      return;
    }
    settlePending(actionId, pending, (current) => {
      current.reject(new WorkshopTavernBridgeTransportError(
        current.kind,
        'timeout',
        undefined,
        {
          stage: 'bridge-response',
          durationMs: Math.max(0, Math.round(timers.now() - startedAt)),
          budgetMs: WORKSHOP_TAVERN_OPERATION_TIMEOUT_MS,
        },
        { actionId, hostRelease: connection?.releaseId },
      ));
    });
  }

  function dispatchAction<TResult>(
    operation: WorkshopTavernBridgeOperation,
    createPending: (
      resolve: (result: TResult) => void,
      reject: (error: Error) => void,
    ) => PendingAction,
    createDelivery: (actionId: string, active: Connection) => ActionDelivery,
  ): Promise<TResult> {
    const active = actionConnection();
    if (!active) {
      return Promise.reject(new WorkshopTavernBridgeTransportError(
        operation,
        'unavailable',
        undefined,
        { stage: 'bridge-connection', durationMs: 0 },
      ));
    }
    const actionId = createActionId();
    const startedAt = timers.now();
    const settled = Deferred.makeUnsafe<TResult, Error>();
    const pending = createPending(
      (result) => { Deferred.doneUnsafe(settled, Exit.succeed(result)); },
      (error) => { Deferred.doneUnsafe(settled, Exit.fail(error)); },
    );
    if (isMutationPending(pending)) {
      pending.terminal = Object.freeze({
        actionId,
        channelId: active.channelId,
        sessionNonce: active.sessionNonce,
      });
    }
    pendingActions.set(actionId, pending);
    let delivery: ActionDelivery | undefined;
    try {
      pending.timer = timers.deadline(WORKSHOP_TAVERN_OPERATION_TIMEOUT_MS, () => {
        onActionDeadline(actionId, pending, startedAt);
      });
      delivery = createDelivery(actionId, active);
      if (delivery.transfer) {
        active.port.postMessage(delivery.message, delivery.transfer);
      } else {
        active.port.postMessage(delivery.message);
      }
    } catch (cause) {
      delivery?.onNotDelivered?.();
      settlePending(actionId, pending, (current) => {
        current.reject(new WorkshopTavernBridgeTransportError(
          operation,
          'not-delivered',
          cause,
          {
            stage: 'bridge-delivery',
            durationMs: Math.max(0, Math.round(timers.now() - startedAt)),
          },
          { actionId, hostRelease: active.releaseId },
        ));
      });
    }
    const outcome = runPromise(Deferred.await(settled));
    pending.outcome = outcome;
    return outcome;
  }

  /** Maintenance commands fail the connection of a host that does not know them. */
  function dispatchMaintenanceAction<TResult>(
    operation: 'inspect' | 'prepare-maintenance' | 'prepare-reset' | 'prepare-global-reset' | 'apply-maintenance',
    createPending: Parameters<typeof dispatchAction<TResult>>[1],
    createDelivery: Parameters<typeof dispatchAction<TResult>>[2],
  ): Promise<TResult> {
    const supported = state.status === 'ready'
      && state.installationMaintenance === true
      && (operation !== 'prepare-reset' || state.installationReset === true)
      && (operation !== 'prepare-global-reset' || state.installationGlobalReset === true);
    if (!supported) {
      return Promise.reject(new WorkshopTavernBridgeTransportError(
        operation,
        'unsupported',
        undefined,
        { stage: 'bridge-connection', durationMs: 0 },
        { hostRelease: state.status === 'ready' ? state.releaseId : undefined },
      ));
    }
    return dispatchAction(operation, createPending, createDelivery);
  }

  function setModalDismissible(dismissible: boolean): void {
    const control = modalControl;
    if (!control || control.dismissible === dismissible) return;
    modalControl = Object.freeze({ ...control, dismissible });
    if (state.status === 'ready') {
      publish({ ...state, dismissible });
    } else if (state.status === 'invalidated') {
      publish({ ...state, dismissible });
    }
  }

  function failConnection(
    operation: WorkshopTavernClientFailureOperation,
    error: unknown,
  ): void {
    if (!connectionFailureReported) {
      connectionFailureReported = true;
      reportWorkshopTavernClientFailure(error, operation, connection?.releaseId);
    }
    closeConnection(
      state.status === 'ready' || state.status === 'invalidated'
        ? {
            status: 'invalidated',
            reason: 'protocol',
            dismissible: modalControl?.dismissible ?? false,
          }
        : { status: 'failed', reason: 'controller-incompatible' },
    );
  }

  function recoverConnectionForTerminal(
    operation: WorkshopTavernClientFailureOperation,
    error: unknown,
  ): void {
    if (!connectionFailureReported) {
      connectionFailureReported = true;
      reportWorkshopTavernClientFailure(error, operation, connection?.releaseId);
    }
    cancelConnectionDeadline();
    discardAttempt();
    publish(CONNECTING_STATE);
    startConnectionDeadline('terminal-recovery');
  }

  function recoverAdmittedApplyConnection(
    operation: WorkshopTavernClientFailureOperation,
    error: unknown,
  ): boolean {
    const admitted = [...pendingActions.values()].some((pending) => (
      isMutationPending(pending) && pending.admitted
    ));
    if (!admitted) return false;
    recoverConnectionForTerminal(operation, error);
    return true;
  }

  function acknowledgeApplyTerminal(
    active: Connection,
    actionId: string,
    outcome?: Promise<unknown>,
  ): void {
    // Promise settlement is deliberately complete before this function runs.
    // Keeping the consumed identity lets a replay receive another ACK without
    // ever resolving or rejecting the same action twice.
    const replay = active.terminalActionId !== null;
    consumedApplyTerminal = Object.freeze({
      actionId,
      channelId: active.channelId,
      sessionNonce: active.sessionNonce,
    });
    try {
      active.port.postMessage(workshopTavernFrameMessageCodec.encode({
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId: active.channelId,
        sessionNonce: active.sessionNonce,
        type: 'terminal-ack',
        actionId,
      }));
    } catch (error) {
      recoverConnectionForTerminal('port_messageerror', error);
      return;
    }
    finishDeferredInvalidation(actionId, outcome);
    if (replay && deferredInvalidation === null) {
      afterCallerSettles(outcome, () => {
        if (
          consumedApplyTerminal?.actionId !== actionId
          || connection !== active
        ) {
          return;
        }
        // A frame that already reported its session ended keeps that report.
        closeConnection(state.status === 'failed' || state.status === 'invalidated'
          ? state
          : {
              status: 'invalidated',
              reason: 'reloaded',
              dismissible: false,
            });
      });
    }
  }

  function startConnectionDeadline(
    phase: 'initial-offer' | 'terminal-recovery',
  ): void {
    cancelConnectionDeadline();
    connectionDeadlinePhase = phase;
    connectionTimer = timers.deadline(phase === 'initial-offer'
      ? WORKSHOP_TAVERN_STARTUP_TIMEOUT_MS
      : WORKSHOP_TAVERN_HANDSHAKE_TIMEOUT_MS, () => {
      connectionTimer = null;
      connectionDeadlinePhase = null;
      if (state.status === 'connecting') {
        failConnection(
          'connection_deadline',
          new WorkshopTavernClientRuntimeError('connection-timeout'),
        );
      }
    });
  }

  function invalidateUnknownApply(actionId: string): void {
    const pending = pendingActions.get(actionId);
    if (!isMutationPending(pending)) return;
    const settled = settlePending(actionId, pending, (current) => {
      current.reject(new WorkshopTavernBridgeActionError(
        'apply-outcome-unknown',
        true,
        undefined,
        actionId,
        undefined,
        { hostRelease: connection?.releaseId },
      ));
    });
    if (settled) {
      notifyMutationTerminal({ kind: mutationTerminalKind(pending), outcome: 'unknown' });
      retainUnreceivedTerminal(pending);
    }
    applyOutcomeUnknown = true;
    setModalDismissible(false);
    closeConnection({
      status: 'invalidated',
      reason: 'apply-outcome-unknown',
      dismissible: false,
    });
  }

  function receivePortMessage(
    expected: Connection,
    event: MessageEvent<unknown>,
  ): void {
    const active = connection;
    if (active !== expected) return;
    const decoded = workshopTavernHostMessageCodec.safeDecode(event.data);
    if (!decoded.success) {
      failConnection(
        'port_message_decoding',
        new WorkshopTavernClientRuntimeError('port-message-invalid', { cause: decoded.error }),
      );
      return;
    }
    const message = decoded.data.data;
    if (
      message.channelId !== active.channelId
      || message.sessionNonce !== active.sessionNonce
    ) {
      failConnection(
        'port_message_identity',
        new WorkshopTavernClientRuntimeError('port-message-mismatched'),
      );
      return;
    }
    if (message.type === 'ready' || message.type === 'terminal-ready') {
      if (
        active.ready
        || message.actionId !== active.attemptId
        || (message.type === 'terminal-ready'
          ? message.terminalActionId !== active.terminalActionId
          : active.terminalActionId !== null)
      ) {
        failConnection(
          'port_message_sequencing',
          new WorkshopTavernClientRuntimeError('port-message-out-of-order'),
        );
        return;
      }
      active.ready = true;
      active.releaseId = message.releaseId;
      if (message.type === 'ready') {
        installationMaintenance = message.capabilities.installationMaintenance === true;
        installationReset = message.capabilities.installationReset === true;
        installationGlobalReset = message.capabilities.installationGlobalReset === true;
      }
      cancelConnectionDeadline();
      const dismissible = modalControl?.dismissible ?? true;
      modalControl = Object.freeze({
        attemptId: active.attemptId,
        channelId: active.channelId,
        sessionNonce: active.sessionNonce,
        dismissible,
      });
      // A terminal-only recovery port delivers one retained terminal. It
      // never becomes the business-ready session, so neither the connected
      // state nor any action can reach the host through it.
      if (active.terminalActionId !== null) return;
      publish({
        status: 'ready',
        releaseId: message.releaseId,
        generation: message.generation,
        dismissible,
        ...(installationMaintenance ? { installationMaintenance: true } : {}),
        ...(installationReset ? { installationReset: true } : {}),
        ...(installationGlobalReset ? { installationGlobalReset: true } : {}),
      });
      synchronizeReportingConsent();
      return;
    }
    const terminalOnly = active.terminalActionId !== null;
    if (
      !active.ready
      || (terminalOnly
        // A terminal-only port carries its retained terminal, plus any live
        // host theme for a business session it never resumes.
        ? message.type !== 'theme' && (
          !isMutationTerminalMessage(message)
          || message.actionId !== active.terminalActionId
        )
        : state.status !== 'ready')
    ) {
      failConnection(
        'port_message_sequencing',
        new WorkshopTavernClientRuntimeError('port-message-out-of-order'),
      );
      return;
    }
    if (message.type === 'session-invalidated') {
      const activeApply = [...pendingActions].find(([, pending]) => (
        isMutationPending(pending)
      ));
      if (activeApply) {
        const [actionId, pending] = activeApply;
        cancelPendingDeadline(pending);
        deferredInvalidation = Object.freeze({
          actionId,
          reason: message.reason,
          dismissible: modalControl?.dismissible ?? false,
        });
        return;
      }
      closeConnection({
        status: 'invalidated',
        reason: message.reason,
        dismissible: modalControl?.dismissible ?? false,
      });
      return;
    }
    if (message.type === 'theme') {
      if (message.actionId !== active.attemptId) {
        failConnection(
          'port_message_identity',
          new WorkshopTavernClientRuntimeError('port-message-mismatched'),
        );
        return;
      }
      if (!terminalOnly && state.status === 'ready') {
        publish({ ...state, theme: message.theme });
      }
      return;
    }
    if (message.type === 'modal-state') {
      failConnection(
        'port_message_sequencing',
        new WorkshopTavernClientRuntimeError('port-message-out-of-order'),
      );
      return;
    }
    const pending = pendingActions.get(message.actionId);
    if (message.type === 'result') {
      if (pending?.kind === 'apply') {
        const settled = settlePending(message.actionId, pending, (current) => {
          if (current.kind !== 'apply') return;
          current.resolve({
            sourceSnapshotId: message.sourceSnapshotId,
            snapshotId: message.snapshotId,
            snapshotBytes: message.snapshotBytes,
            partial: message.partial,
          });
        });
        if (settled) {
          notifyMutationTerminal({ kind: 'apply', outcome: 'result' });
          acknowledgeApplyTerminal(active, message.actionId, pending.outcome);
        }
        return;
      }
      if (active.terminalActionId === message.actionId) {
        acknowledgeApplyTerminal(active, message.actionId);
      }
      return;
    }
    if (message.type === 'maintenance-result') {
      if (pending?.kind === 'apply-maintenance') {
        const settled = settlePending(message.actionId, pending, (current) => {
          if (current.kind !== 'apply-maintenance') return;
          current.resolve(Object.freeze({
            previewId: message.previewId,
            inspection: message.inspection,
          }));
        });
        if (settled) {
          notifyMutationTerminal({ kind: 'maintenance', outcome: 'result' });
          acknowledgeApplyTerminal(active, message.actionId, pending.outcome);
        }
        return;
      }
      if (active.terminalActionId === message.actionId) {
        acknowledgeApplyTerminal(active, message.actionId);
      }
      return;
    }
    if (message.type === 'failure' && isMutationPending(pending)) {
      const settled = settlePending(message.actionId, pending, (current) => {
        current.reject(new WorkshopTavernBridgeActionError(
          message.code,
          message.partial,
          message.diagnostic,
          message.actionId,
          message.evidence,
          { hostRelease: active.releaseId },
        ));
      });
      if (settled) {
        notifyMutationTerminal({ kind: mutationTerminalKind(pending), outcome: 'failure' });
        acknowledgeApplyTerminal(active, message.actionId, pending.outcome);
      }
      return;
    }
    if (!pending) {
      if (message.type === 'failure') {
        if (active.terminalActionId === message.actionId) {
          acknowledgeApplyTerminal(active, message.actionId);
        }
        return;
      }
      return;
    }
    if (message.type === 'apply-state') {
      if (!isMutationPending(pending)) {
        failConnection(
          'port_message_sequencing',
          new WorkshopTavernClientRuntimeError('port-message-out-of-order'),
        );
        return;
      }
      // `preflight` is the controller's admission acknowledgement. From this
      // point onward the controller owns the only truthful terminal; a local
      // wall-clock deadline must not race work that may later mutate.
      cancelPendingDeadline(pending);
      pending.admitted = true;
      pending.onState?.({
        state: message.state,
      });
      return;
    }
    if (message.type === 'snapshot' && pending.kind === 'capture') {
      settlePending(message.actionId, pending, (current) => {
        if (current.kind !== 'capture') return;
        current.resolve(Object.freeze({
          snapshotId: message.snapshotId,
          snapshotBytes: message.snapshotBytes,
        }));
      });
      return;
    }
    if (message.type === 'installations' && pending.kind === 'inspect') {
      settlePending(message.actionId, pending, (current) => {
        if (current.kind !== 'inspect') return;
        current.resolve(message.inspection);
      });
      return;
    }
    if (
      message.type === 'maintenance-prepared'
      && pending.kind === 'prepare-maintenance'
    ) {
      settlePending(message.actionId, pending, (current) => {
        if (current.kind !== 'prepare-maintenance') return;
        current.resolve(Object.freeze({
          inspectionId: message.inspectionId,
          previewId: message.previewId,
          planHash: message.planHash,
          summary: message.summary,
        }));
      });
      return;
    }
    if (message.type === 'reset-prepared' && pending.kind === 'prepare-reset') {
      settlePending(message.actionId, pending, (current) => {
        if (current.kind !== 'prepare-reset') return;
        current.resolve(Object.freeze({
          inspectionId: message.inspectionId,
          previewId: message.previewId,
          planHash: message.planHash,
          summary: message.summary,
        }));
      });
      return;
    }
    if (message.type === 'global-reset-prepared' && pending.kind === 'prepare-global-reset') {
      settlePending(message.actionId, pending, (current) => {
        if (current.kind !== 'prepare-global-reset') return;
        current.resolve(Object.freeze({
          previewId: message.previewId,
          planHash: message.planHash,
          summary: message.summary,
        }));
      });
      return;
    }
    if (message.type === 'prepared' && pending.kind === 'prepare') {
      settlePending(message.actionId, pending, (current) => {
        if (current.kind !== 'prepare') return;
        current.resolve({
          snapshotId: message.snapshotId,
          previewId: message.previewId,
          planHash: message.planHash,
        });
      });
      return;
    }
    if (message.type === 'failure') {
      const cancelled = pending.kind === 'cancel' && message.code === 'cancelled';
      const settled = settlePending(message.actionId, pending, () => {
        if (cancelled) {
          pending.resolve();
        } else {
          pending.reject(new WorkshopTavernBridgeActionError(
            message.code,
            message.partial,
            message.diagnostic,
            message.actionId,
            message.evidence,
            { hostRelease: active.releaseId },
          ));
        }
      });
      if (settled && cancelled) notifyCancellation();
      return;
    }
    failConnection(
      'port_message_sequencing',
      new WorkshopTavernClientRuntimeError('port-message-out-of-order'),
    );
  }

  function offersConsumedTerminal(message: WorkshopTavernHostMessage): boolean {
    return message.type === 'terminal-ready'
      && consumedApplyTerminal?.actionId === message.terminalActionId
      && consumedApplyTerminal.channelId === message.channelId
      && consumedApplyTerminal.sessionNonce === message.sessionNonce;
  }

  function receiveWindowMessage(event: MessageEvent<unknown>): void {
    if (
      leases === 0
      || event.source !== options.targetWindow.parent
      || event.origin.length === 0
    ) {
      return;
    }
    const connectionIsLive = state.status === 'connecting'
      || connection !== null
      || consumedApplyTerminal !== null;
    if (parentOrigin !== null && event.origin !== parentOrigin) {
      event.ports[0]?.close();
      if (connectionIsLive) {
        failConnection(
          'window_message_identity',
          new WorkshopTavernClientRuntimeError('window-message-mismatched'),
        );
      }
      return;
    }
    // Other extensions share the Tavern page and may post to every frame, with
    // ports of their own. Only a message that names the Workshop host is judged.
    if (!namesWorkshopHost(event.data)) return;
    const decoded = workshopTavernHostMessageCodec.safeDecode(event.data);
    if (
      decoded.success
      && decoded.data.data.type === 'modal-state'
      && event.ports.length === 0
    ) {
      const message = decoded.data.data;
      if (
        parentOrigin === null
        || modalControl === null
        || message.actionId !== modalControl.attemptId
        || message.channelId !== modalControl.channelId
        || message.sessionNonce !== modalControl.sessionNonce
      ) {
        return;
      }
      setModalDismissible(message.dismissible);
      return;
    }
    if (event.ports.length !== 1) return;
    if (!connectionIsLive) {
      event.ports[0].close();
      return;
    }
    if (
      applyOutcomeUnknown
      && !(decoded.success && offersConsumedTerminal(decoded.data.data))
    ) {
      // Only the unknown mutation's own terminal may still be acknowledged.
      event.ports[0]?.close();
      return;
    }
    if (!decoded.success) {
      event.ports[0]?.close();
      failConnection(
        'window_message_decoding',
        new WorkshopTavernClientRuntimeError('window-message-invalid', { cause: decoded.error }),
      );
      return;
    }
    if (
      decoded.data.data.type !== 'ready'
      && decoded.data.data.type !== 'terminal-ready'
    ) {
      event.ports[0]?.close();
      failConnection(
        'window_message_sequencing',
        new WorkshopTavernClientRuntimeError('window-message-out-of-order'),
      );
      return;
    }
    const ready = decoded.data.data;
    const pendingTerminal = ready.type === 'terminal-ready'
      ? pendingActions.get(ready.terminalActionId)
      : undefined;
    const terminalRecoveryOffer = ready.type === 'terminal-ready'
      && (
        isMutationPending(pendingTerminal)
        || offersConsumedTerminal(ready)
        || state.status === 'connecting'
      );
    if (state.status !== 'connecting' && !terminalRecoveryOffer) {
      event.ports[0]?.close();
      failConnection(
        'window_message_sequencing',
        new WorkshopTavernClientRuntimeError('window-message-out-of-order'),
      );
      return;
    }
    parentOrigin ??= event.origin;
    if (connectionDeadlinePhase === 'initial-offer') {
      // The frame bounds only offer discovery. Once it sends the handshake, the
      // host owns controller readiness and removes a failed session on its own
      // deadline; retaining a second timer here can close the port first.
      cancelConnectionDeadline();
    }
    discardAttempt();
    if (ready.type === 'terminal-ready' && state.status === 'ready') {
      // The business port just closed; its replacement only replays a terminal.
      publish(CONNECTING_STATE);
    }
    const port = event.ports[0];
    const attempt: Connection = {
      attemptId: ready.actionId,
      channelId: ready.channelId,
      sessionNonce: ready.sessionNonce,
      terminalActionId: ready.type === 'terminal-ready'
        ? ready.terminalActionId
        : null,
      port,
      ready: false,
    };
    connection = attempt;
    port.addEventListener('message', (portEvent) => {
      receivePortMessage(attempt, portEvent);
    });
    port.addEventListener('messageerror', () => {
      if (connection === attempt) {
        const error = new WorkshopTavernClientRuntimeError('port-messageerror');
        if (!recoverAdmittedApplyConnection('port_messageerror', error)) {
          failConnection('port_messageerror', error);
        }
      }
    });
    port.start();
    try {
      port.postMessage(workshopTavernFrameMessageCodec.encode({
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId: ready.channelId,
        sessionNonce: ready.sessionNonce,
        type: 'handshake',
        actionId: ready.actionId,
        capabilities: { pageOwnedChrome: true },
      }));
    } catch (error) {
      failConnection('handshake_delivery', error);
    }
  }

  function receiveWindowMessageError(event: MessageEvent<unknown>): void {
    if (
      leases === 0
      || applyOutcomeUnknown
      || event.source !== options.targetWindow.parent
      || event.origin.length === 0
      || (parentOrigin !== null && event.origin !== parentOrigin)
    ) {
      return;
    }
    if (state.status !== 'connecting' && connection === null) {
      event.ports[0]?.close();
      return;
    }
    failConnection(
      'window_messageerror',
      new WorkshopTavernClientRuntimeError('window-messageerror'),
    );
  }

  function onPageHide(): void {
    modalControl = null;
    closeConnection(UNAVAILABLE_STATE);
    parentOrigin = null;
  }

  function requestModalDismissal(): boolean {
    const control = modalControl;
    if (
      leases === 0
      || parentOrigin === null
      || control === null
      || !control.dismissible
    ) {
      return false;
    }
    try {
      options.targetWindow.parent.postMessage(
        workshopTavernFrameMessageCodec.encode({
          source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
          channelId: control.channelId,
          sessionNonce: control.sessionNonce,
          type: 'dismiss-modal',
          actionId: control.attemptId,
        }),
        parentOrigin === 'null' ? '*' : parentOrigin,
      );
      return true;
    } catch (error) {
      failConnection('dismissal_delivery', error);
      return false;
    }
  }

  function receiveKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (requestModalDismissal()) event.preventDefault();
  }

  return Object.freeze({
    connect(): () => void {
      leases += 1;
      if (leases === 1) {
        connectionFailureReported = false;
        applyOutcomeUnknown = false;
        modalControl = null;
        consumedApplyTerminal = null;
        installationMaintenance = false;
        installationReset = false;
        installationGlobalReset = false;
        options.targetWindow.addEventListener('message', receiveWindowMessage);
        options.targetWindow.addEventListener(
          'messageerror',
          receiveWindowMessageError,
        );
        options.targetWindow.addEventListener('keydown', receiveKeyDown);
        options.targetWindow.addEventListener('pagehide', onPageHide);
        stopReportingPreferenceSubscription = subscribeErrorReportingPreference(
          synchronizeReportingConsent,
        );
        if (options.targetWindow.parent === options.targetWindow) {
          publish(UNAVAILABLE_STATE);
        } else {
          publish(CONNECTING_STATE);
          startConnectionDeadline('initial-offer');
          try {
            options.targetWindow.parent.postMessage(
              workshopTavernConnectionRequestCodec.encode({
                source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
                type: 'request-connection',
                documentId,
              }),
              '*',
            );
          // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- discovery is optional: historical hosts still offer on load or retry
          } catch {}
        }
      }
      let connected = true;
      return () => {
        if (!connected) return;
        connected = false;
        leases -= 1;
        if (leases === 0) {
          stopReportingPreferenceSubscription?.();
          stopReportingPreferenceSubscription = null;
          options.targetWindow.removeEventListener('message', receiveWindowMessage);
          options.targetWindow.removeEventListener(
            'messageerror',
            receiveWindowMessageError,
          );
          options.targetWindow.removeEventListener('keydown', receiveKeyDown);
          options.targetWindow.removeEventListener('pagehide', onPageHide);
          closeConnection(UNAVAILABLE_STATE);
          parentOrigin = null;
          applyOutcomeUnknown = false;
          modalControl = null;
          consumedApplyTerminal = null;
        }
      };
    },
    getSnapshot: () => state,
    getServerSnapshot: () => UNAVAILABLE_STATE,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    captureSnapshot(): Promise<WorkshopTavernCapturedSnapshotV1> {
      return dispatchAction<WorkshopTavernCapturedSnapshotV1>(
        'capture',
        (resolve, reject) => ({
          kind: 'capture',
          timer: null,
          resolve,
          reject,
        }),
        (actionId, active) => ({
          message: workshopTavernFrameMessageCodec.encode({
            source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
            channelId: active.channelId,
            sessionNonce: active.sessionNonce,
            type: 'capture-snapshot',
            actionId,
          }),
        }),
      );
    },
    prepareApply(
      plan: WorkshopTavernApplyPlan,
      copyRegistrySnapshot: () => WorkshopTavernRegistrySnapshotTransferV1,
      artifacts: readonly WorkshopTavernArtifactTransferV1[],
      historicalDocuments?: WorkshopTavernHistoricalDocuments,
      onAction?: (actionId: string) => void,
    ): Promise<WorkshopTavernPreparedApplyV1> {
      return dispatchAction<WorkshopTavernPreparedApplyV1>(
        'prepare',
        (resolve, reject) => ({
          kind: 'prepare',
          timer: null,
          resolve,
          reject,
        }),
        (actionId, active) => {
          onAction?.(actionId);
          const registrySnapshotTransfer = copyRegistrySnapshot();
          return {
            message: workshopTavernFrameMessageCodec.encode({
              source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
              channelId: active.channelId,
              sessionNonce: active.sessionNonce,
              type: 'prepare-apply',
              actionId,
              plan,
              registrySnapshot: registrySnapshotTransfer,
              artifacts: [...artifacts],
              ...(historicalDocuments && { historicalDocuments }),
            }),
            transfer: [...new Set([
              registrySnapshotTransfer.descriptorBytes.buffer,
              registrySnapshotTransfer.indexBytes.buffer,
              ...historicalDocuments?.map(({ bytes }) => bytes.buffer) ?? [],
              ...artifacts.flatMap((artifact) => [
                artifact.releaseDocumentBytes.buffer,
                artifact.artifactBytes.buffer,
              ]),
            ].filter((buffer): buffer is ArrayBuffer => (
              buffer instanceof ArrayBuffer
            )))],
          };
        },
      );
    },
    applyPrepared(
      previewId: string,
      onState?: (state: WorkshopTavernApplyStateV1) => void,
      openImportPort?: () => MessagePort,
    ): Promise<WorkshopTavernApplyResultV1> {
      return dispatchAction<WorkshopTavernApplyResultV1>(
        'apply',
        (resolve, reject) => ({
          kind: 'apply',
          timer: null,
          resolve,
          reject,
          admitted: false,
          ...(onState ? { onState } : {}),
        }),
        (actionId, active) => {
          const message = workshopTavernFrameMessageCodec.encode({
            source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
            channelId: active.channelId,
            sessionNonce: active.sessionNonce,
            type: 'apply-prepared',
            actionId,
            previewId,
          });
          const port = openImportPort?.();
          return port ? { message, transfer: [port], onNotDelivered: () => port.close() } : { message };
        },
      );
    },
    cancelPrepared(): Promise<void> {
      return dispatchAction<void>(
        'cancel',
        (resolve, reject) => ({
          kind: 'cancel',
          timer: null,
          resolve: () => resolve(undefined),
          reject,
        }),
        (actionId, active) => ({
          message: workshopTavernFrameMessageCodec.encode({
            source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
            channelId: active.channelId,
            sessionNonce: active.sessionNonce,
            type: 'cancel',
            actionId,
          }),
        }),
      );
    },
    inspectInstallations(): Promise<WorkshopTavernInstallationInspectionV1> {
      return dispatchMaintenanceAction<WorkshopTavernInstallationInspectionV1>(
        'inspect',
        (resolve, reject) => ({
          kind: 'inspect',
          timer: null,
          resolve,
          reject,
        }),
        (actionId, active) => ({
          message: workshopTavernFrameMessageCodec.encode({
            source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
            channelId: active.channelId,
            sessionNonce: active.sessionNonce,
            type: 'inspect-installations',
            actionId,
          }),
        }),
      );
    },
    prepareMaintenance(
      inspectionId: string,
      repairs: readonly WorkshopTavernMaintenanceRepairV1[],
    ): Promise<WorkshopTavernPreparedMaintenanceV1> {
      return dispatchMaintenanceAction<WorkshopTavernPreparedMaintenanceV1>(
        'prepare-maintenance',
        (resolve, reject) => ({
          kind: 'prepare-maintenance',
          timer: null,
          resolve,
          reject,
        }),
        (actionId, active) => ({
          message: workshopTavernFrameMessageCodec.encode({
            source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
            channelId: active.channelId,
            sessionNonce: active.sessionNonce,
            type: 'prepare-maintenance',
            actionId,
            inspectionId,
            repairs: repairs.map(({ op, handle }) => ({ op, handle })),
          }),
        }),
      );
    },
    prepareReset(
      inspectionId: string,
      manifest?: unknown,
    ): Promise<WorkshopTavernPreparedResetV1> {
      return dispatchMaintenanceAction<WorkshopTavernPreparedResetV1>(
        'prepare-reset',
        (resolve, reject) => ({
          kind: 'prepare-reset',
          timer: null,
          resolve,
          reject,
        }),
        (actionId, active) => ({
          message: workshopTavernFrameMessageCodec.encode({
            source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
            channelId: active.channelId,
            sessionNonce: active.sessionNonce,
            type: 'prepare-reset',
            actionId,
            inspectionId,
            ...(manifest !== null && typeof manifest === 'object' && !Array.isArray(manifest)
              ? { manifest: manifest as Record<string, unknown> }
              : {}),
          }),
        }),
      );
    },
    prepareGlobalReset(): Promise<WorkshopTavernPreparedGlobalResetV1> {
      return dispatchMaintenanceAction<WorkshopTavernPreparedGlobalResetV1>(
        'prepare-global-reset',
        (resolve, reject) => ({
          kind: 'prepare-global-reset',
          timer: null,
          resolve,
          reject,
        }),
        (actionId, active) => ({
          message: workshopTavernFrameMessageCodec.encode({
            source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
            channelId: active.channelId,
            sessionNonce: active.sessionNonce,
            type: 'prepare-global-reset',
            actionId,
          }),
        }),
      );
    },
    applyMaintenance(
      previewId: string,
      planHash: string,
      onState?: (state: WorkshopTavernApplyStateV1) => void,
    ): Promise<WorkshopTavernMaintenanceResultV1> {
      return dispatchMaintenanceAction<WorkshopTavernMaintenanceResultV1>(
        'apply-maintenance',
        (resolve, reject) => ({
          kind: 'apply-maintenance',
          timer: null,
          resolve,
          reject,
          admitted: false,
          ...(onState ? { onState } : {}),
        }),
        (actionId, active) => ({
          message: workshopTavernFrameMessageCodec.encode({
            source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
            channelId: active.channelId,
            sessionNonce: active.sessionNonce,
            type: 'apply-maintenance',
            actionId,
            previewId,
            planHash,
          }),
        }),
      );
    },
    subscribeMutationTerminals(
      listener: (terminal: WorkshopTavernMutationTerminal) => void,
    ): () => void {
      terminalListeners.add(listener);
      return () => terminalListeners.delete(listener);
    },
    subscribeCancellations(listener: () => void): () => void {
      cancellationListeners.add(listener);
      return () => cancellationListeners.delete(listener);
    },
    dismissModal(): void {
      requestModalDismissal();
    },
  });
}

let browserClient: WorkshopTavernBridgeClient | null = null;
let browserDocumentLeaseRelease: (() => void) | null = null;
const SERVER_BRIDGE_CLIENT: WorkshopTavernBridgeClient = Object.freeze({
  connect: () => () => undefined,
  getSnapshot: () => UNAVAILABLE_STATE,
  getServerSnapshot: () => UNAVAILABLE_STATE,
  subscribe: () => () => undefined,
  captureSnapshot: () => Promise.reject(new WorkshopTavernBridgeTransportError(
    'capture',
    'unavailable',
  )),
  prepareApply: () => Promise.reject(new WorkshopTavernBridgeTransportError(
    'prepare',
    'unavailable',
  )),
  applyPrepared: () => Promise.reject(new WorkshopTavernBridgeTransportError(
    'apply',
    'unavailable',
  )),
  cancelPrepared: () => Promise.reject(new WorkshopTavernBridgeTransportError(
    'cancel',
    'unavailable',
  )),
  inspectInstallations: () => Promise.reject(new WorkshopTavernBridgeTransportError(
    'inspect',
    'unavailable',
  )),
  prepareMaintenance: () => Promise.reject(new WorkshopTavernBridgeTransportError(
    'prepare-maintenance',
    'unavailable',
  )),
  prepareReset: () => Promise.reject(new WorkshopTavernBridgeTransportError(
    'prepare-reset',
    'unavailable',
  )),
  prepareGlobalReset: () => Promise.reject(new WorkshopTavernBridgeTransportError(
    'prepare-global-reset',
    'unavailable',
  )),
  applyMaintenance: () => Promise.reject(new WorkshopTavernBridgeTransportError(
    'apply-maintenance',
    'unavailable',
  )),
  subscribeMutationTerminals: () => () => undefined,
  subscribeCancellations: () => () => undefined,
  dismissModal: () => undefined,
});

export function getBrowserWorkshopTavernBridgeClient(reportingAvailable: boolean): WorkshopTavernBridgeClient {
  if (typeof window === 'undefined') return SERVER_BRIDGE_CLIENT;
  browserClient ??= createWorkshopTavernBridgeClient({ targetWindow: window, reportingAvailable });
  return browserClient;
}

/**
 * Lazily owns one Tavern bridge lease for the current document. Route owners
 * intentionally receive no disposer: only pagehide ends this document-scoped
 * capability, including when the document enters the back-forward cache.
 */
export function activateBrowserWorkshopTavernBridgeForDocument(reportingAvailable: boolean): void {
  if (typeof window === 'undefined' || browserDocumentLeaseRelease !== null) {
    return;
  }
  const targetWindow = window;
  const disconnect = getBrowserWorkshopTavernBridgeClient(reportingAvailable).connect();
  const release = () => {
    if (browserDocumentLeaseRelease !== release) return;
    browserDocumentLeaseRelease = null;
    targetWindow.removeEventListener('pagehide', release);
    disconnect();
  };
  browserDocumentLeaseRelease = release;
  targetWindow.addEventListener('pagehide', release);
}
