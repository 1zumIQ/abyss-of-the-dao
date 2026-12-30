'use client';

import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_HANDSHAKE_TIMEOUT_MS,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_OPERATION_TIMEOUT_MS,
  WORKSHOP_TAVERN_STARTUP_TIMEOUT_MS,
  isWorkshopTavernMutationTerminal,
  workshopTavernConnectionRequestCodec,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageCodec,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHistoricalDocuments,
  type WorkshopTavernHostMessage,
  type WorkshopTavernInstallationInspectionV1,
  type WorkshopTavernMaintenanceRepairV1,
  type WorkshopTavernRegistrySnapshotTransferV1,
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
  type WorkshopTavernMaintenanceOperation,
} from './errors';
import {
  reportWorkshopTavernClientFailure,
  WorkshopTavernClientRuntimeError,
  type WorkshopLocalPreviewFailureDetails,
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
    /** `bridge-unavailable` when this page could not start its bridge at all. */
    reason: 'controller-incompatible' | 'bridge-unavailable';
    failure: WorkshopLocalPreviewFailureDetails;
  }>
  | Readonly<{
    status: 'invalidated';
    reason:
      | 'apply-outcome-unknown'
      | 'character-changed'
      | 'closed'
      | 'reloaded';
    dismissible: boolean;
  }>
  | Readonly<{
    status: 'invalidated';
    reason: 'protocol';
    dismissible: boolean;
    failure: WorkshopLocalPreviewFailureDetails;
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

type HostEnvelopeKey = 'source' | 'channelId' | 'sessionNonce' | 'type' | 'actionId';
type HostMessageOf<Type extends WorkshopTavernHostMessage['type']> = Extract<WorkshopTavernHostMessage, { type: Type }>;
/** What a host message says, without the envelope that routed it here. */
type HostReply<Type extends WorkshopTavernHostMessage['type']> = Readonly<Omit<HostMessageOf<Type>, HostEnvelopeKey>>;

export type WorkshopTavernPreparedMaintenanceV1 = HostReply<'maintenance-prepared'>;
export type WorkshopTavernPreparedResetV1 = HostReply<'reset-prepared'>;
export type WorkshopTavernPreparedGlobalResetV1 = HostReply<'global-reset-prepared'>;
/** Its verifying inspection's handles stay valid for the next repair. */
type WorkshopTavernMaintenanceResultV1 = HostReply<'maintenance-result'>;

/** `unknown`: no terminal arrived, so the mutation may or may not have written. */
export type WorkshopTavernMutationTerminal = Readonly<{
  kind: 'apply' | 'maintenance';
  outcome: 'result' | 'failure' | 'unknown';
}>;

export type WorkshopTavernCapturedSnapshotV1 = HostReply<'snapshot'>;
export type WorkshopTavernPreparedApplyV1 = HostReply<'prepared'>;
export type WorkshopTavernApplyStateV1 = HostReply<'apply-state'>;
export type WorkshopTavernApplyResultV1 = HostReply<'result'>;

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

type PendingAction = {
  readonly kind: WorkshopTavernBridgeOperation;
  timer: Fiber.Fiber<void> | null;
  dispatchMs?: number;
  /** What the caller awaits; work that must follow its settlement waits for it. */
  outcome?: Promise<unknown>;
  /** Resolves the caller with `message` when it is this command's own reply; null when it is not. */
  settlementOf(message: WorkshopTavernHostMessage): (() => void) | null;
  reject(error: Error): void;
  /** The three below belong to a mutation. */
  onState?: (state: WorkshopTavernApplyStateV1) => void;
  admitted: boolean;
  terminal?: ConsumedApplyTerminal;
};

type MutationPendingAction = PendingAction & Readonly<{ kind: 'apply' | 'apply-maintenance' }>;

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

type FrameMessageBody<Message = WorkshopTavernFrameMessage> = Message extends unknown
  ? Omit<Message, 'source' | 'channelId' | 'sessionNonce' | 'actionId'>
  : never;

function encodeFrameMessage(
  { channelId, sessionNonce }: Readonly<{ channelId: string; sessionNonce: string }>,
  actionId: string,
  body: FrameMessageBody,
) {
  return workshopTavernFrameMessageCodec.encode({
    source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
    channelId,
    sessionNonce,
    actionId,
    ...body,
  });
}

/** One command: what it sends, and how it reads the message that answers it. */
type BridgeCommand<Result> = Readonly<{
  operation: WorkshopTavernBridgeOperation;
  deliver(actionId: string): ActionDelivery;
  readReply(message: WorkshopTavernHostMessage): Readonly<{ value: Result }> | null;
  onState?: ((state: WorkshopTavernApplyStateV1) => void) | undefined;
}>;

function isHostMessageOf<Type extends WorkshopTavernHostMessage['type']>(
  message: WorkshopTavernHostMessage,
  type: Type,
): message is HostMessageOf<Type> {
  return message.type === type;
}

function hostReply<Message extends WorkshopTavernHostMessage>(message: Message): Readonly<Omit<Message, HostEnvelopeKey>> {
  const { source: _source, channelId: _channel, sessionNonce: _nonce, type: _type, actionId: _action, ...reply } = message;
  return Object.freeze(reply);
}

/** Reads the host message of one type as the command's reply. */
function repliesWith<Type extends WorkshopTavernHostMessage['type']>(
  type: Type,
): BridgeCommand<Readonly<Omit<HostMessageOf<Type>, HostEnvelopeKey>>>['readReply'] {
  return (message) => (isHostMessageOf(message, type) ? { value: hostReply(message) } : null);
}

type ActionDelivery = Readonly<{
  body: FrameMessageBody;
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

function isSameBridgeState(left: WorkshopTavernBridgeState, right: WorkshopTavernBridgeState): boolean {
  return Object.keys({ ...left, ...right }).every((key) => (
    Object.is(Reflect.get(left, key), Reflect.get(right, key))
  ));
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
  /** Whether the connection being awaited was offered without exactly one port. */
  let malformedOffer = false;
  /** The first failure since the last working connection: the one a closed bridge shows. */
  let connectionFailure: WorkshopLocalPreviewFailureDetails | null = null;
  let deferredInvalidation: DeferredSessionInvalidation | null = null;
  let consumedApplyTerminal: ConsumedApplyTerminal | null = null;
  let stopReportingPreferenceSubscription: (() => void) | null = null;
  let reportingConsentSent: Readonly<{ attemptId: string; enabled: boolean }> | null = null;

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
    if (isSameBridgeState(state, next)) return;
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
          dispatchMs: current.dispatchMs,
          durationMs: Math.max(0, Math.round(timers.now() - startedAt)),
          budgetMs: WORKSHOP_TAVERN_OPERATION_TIMEOUT_MS,
        },
        { actionId, hostRelease: connection?.releaseId },
      ));
    });
  }

  function dispatchAction<TResult>(command: BridgeCommand<TResult>): Promise<TResult> {
    const { operation, onState } = command;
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
    const pending: PendingAction = {
      kind: operation,
      timer: null,
      settlementOf: (message) => {
        const reply = command.readReply(message);
        return reply && (() => { Deferred.doneUnsafe(settled, Exit.succeed(reply.value)); });
      },
      reject: (error) => { Deferred.doneUnsafe(settled, Exit.fail(error)); },
      admitted: false,
      ...(onState ? { onState } : {}),
    };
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
      delivery = command.deliver(actionId);
      const message = encodeFrameMessage(active, actionId, delivery.body);
      if (delivery.transfer) {
        active.port.postMessage(message, delivery.transfer);
      } else {
        active.port.postMessage(message);
      }
      if (!isMutationPending(pending)) pending.dispatchMs = Math.max(0, Math.round(timers.now() - startedAt));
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
    command: BridgeCommand<TResult> & Readonly<{ operation: WorkshopTavernMaintenanceOperation }>,
  ): Promise<TResult> {
    const { operation } = command;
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
    return dispatchAction(command);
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

  function reportConnectionFailure(
    operation: WorkshopTavernClientFailureOperation,
    error: unknown,
  ): WorkshopLocalPreviewFailureDetails {
    connectionFailure ??= reportWorkshopTavernClientFailure(error, operation, connection?.releaseId);
    return connectionFailure;
  }

  function failConnection(
    operation: WorkshopTavernClientFailureOperation,
    error: unknown,
  ): void {
    const failure = reportConnectionFailure(operation, error);
    closeConnection(
      state.status === 'ready' || state.status === 'invalidated'
        ? {
            status: 'invalidated',
            reason: 'protocol',
            dismissible: modalControl?.dismissible ?? false,
            failure,
          }
        : { status: 'failed', reason: 'controller-incompatible', failure },
    );
  }

  function recoverConnectionForTerminal(
    operation: WorkshopTavernClientFailureOperation,
    error: unknown,
  ): void {
    reportConnectionFailure(operation, error);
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
      active.port.postMessage(encodeFrameMessage(active, actionId, { type: 'terminal-ack' }));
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
    malformedOffer = false;
    connectionTimer = timers.deadline(phase === 'initial-offer'
      ? WORKSHOP_TAVERN_STARTUP_TIMEOUT_MS
      : WORKSHOP_TAVERN_HANDSHAKE_TIMEOUT_MS, () => {
      connectionTimer = null;
      connectionDeadlinePhase = null;
      if (state.status === 'connecting') {
        failConnection(
          'connection_deadline',
          new WorkshopTavernClientRuntimeError(malformedOffer ? 'window-message-ports-invalid' : 'connection-timeout'),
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
      if (message.type === 'terminal-ready') return;
      connectionFailure = null;
      const { installationMaintenance, installationReset, installationGlobalReset } = message.capabilities;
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
          !isWorkshopTavernMutationTerminal(message)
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
    const settlement = pending?.settlementOf(message) ?? null;
    if (message.type === 'result' || message.type === 'maintenance-result') {
      if (isMutationPending(pending) && settlement !== null) {
        if (settlePending(message.actionId, pending, settlement)) {
          notifyMutationTerminal({ kind: mutationTerminalKind(pending), outcome: 'result' });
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
      pending.onState?.(hostReply(message));
      return;
    }
    if (settlement !== null) {
      const settled = settlePending(message.actionId, pending, settlement);
      if (settled && pending.kind === 'cancel') notifyCancellation();
      return;
    }
    if (message.type === 'failure') {
      settlePending(message.actionId, pending, (current) => {
        current.reject(new WorkshopTavernBridgeActionError(
          message.code,
          message.partial,
          message.diagnostic,
          message.actionId,
          message.evidence,
          { hostRelease: active.releaseId },
        ));
      });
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
    if (event.ports.length !== 1) {
      // The host may offer again, so a malformed offer only names why the wait ended.
      malformedOffer ||= decoded.success
        && (decoded.data.data.type === 'ready' || decoded.data.data.type === 'terminal-ready');
      return;
    }
    const [port] = event.ports;
    if (!connectionIsLive) {
      port.close();
      return;
    }
    if (
      applyOutcomeUnknown
      && !(decoded.success && offersConsumedTerminal(decoded.data.data))
    ) {
      // Only the unknown mutation's own terminal may still be acknowledged.
      port.close();
      return;
    }
    if (!decoded.success) {
      port.close();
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
      port.close();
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
      port.close();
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
      port.postMessage(encodeFrameMessage(ready, ready.actionId, {
        type: 'handshake',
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
        encodeFrameMessage(control, control.attemptId, { type: 'dismiss-modal' }),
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
        connectionFailure = null;
        applyOutcomeUnknown = false;
        modalControl = null;
        consumedApplyTerminal = null;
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
    captureSnapshot: () => dispatchAction({
      operation: 'capture',
      deliver: () => ({ body: { type: 'capture-snapshot' } }),
      readReply: repliesWith('snapshot'),
    }),
    prepareApply: (plan, copyRegistrySnapshot, artifacts, historicalDocuments, onAction) => dispatchAction({
      operation: 'prepare',
      deliver: (actionId) => {
        onAction?.(actionId);
        const registrySnapshot = copyRegistrySnapshot();
        return {
          body: {
            type: 'prepare-apply',
            plan,
            registrySnapshot,
            artifacts: [...artifacts],
            ...(historicalDocuments && { historicalDocuments }),
          },
          transfer: [...new Set([
            registrySnapshot.descriptorBytes.buffer,
            registrySnapshot.indexBytes.buffer,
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
      readReply: repliesWith('prepared'),
    }),
    applyPrepared: (previewId, onState, openImportPort) => dispatchAction({
      operation: 'apply',
      deliver: () => {
        const port = openImportPort?.();
        return {
          body: { type: 'apply-prepared', previewId },
          ...(port ? { transfer: [port], onNotDelivered: () => port.close() } : {}),
        };
      },
      readReply: repliesWith('result'),
      onState,
    }),
    // The host confirms a cancel with the `cancelled` failure.
    cancelPrepared: () => dispatchAction({
      operation: 'cancel',
      deliver: () => ({ body: { type: 'cancel' } }),
      readReply: (message) => (
        message.type === 'failure' && message.code === 'cancelled' ? { value: undefined } : null
      ),
    }),
    inspectInstallations: () => dispatchMaintenanceAction({
      operation: 'inspect',
      deliver: () => ({ body: { type: 'inspect-installations' } }),
      readReply: (message) => (message.type === 'installations' ? { value: message.inspection } : null),
    }),
    prepareMaintenance: (inspectionId, repairs) => dispatchMaintenanceAction({
      operation: 'prepare-maintenance',
      deliver: () => ({
        body: { type: 'prepare-maintenance', inspectionId, repairs: repairs.map(({ op, handle }) => ({ op, handle })) },
      }),
      readReply: repliesWith('maintenance-prepared'),
    }),
    prepareReset: (inspectionId, manifest) => dispatchMaintenanceAction({
      operation: 'prepare-reset',
      deliver: () => ({
        body: {
          type: 'prepare-reset',
          inspectionId,
          ...(manifest !== null && typeof manifest === 'object' && !Array.isArray(manifest)
            ? { manifest: manifest as Record<string, unknown> }
            : {}),
        },
      }),
      readReply: repliesWith('reset-prepared'),
    }),
    prepareGlobalReset: () => dispatchMaintenanceAction({
      operation: 'prepare-global-reset',
      deliver: () => ({ body: { type: 'prepare-global-reset' } }),
      readReply: repliesWith('global-reset-prepared'),
    }),
    applyMaintenance: (previewId, planHash, onState) => dispatchMaintenanceAction({
      operation: 'apply-maintenance',
      deliver: () => ({ body: { type: 'apply-maintenance', previewId, planHash } }),
      readReply: repliesWith('maintenance-result'),
      onState,
    }),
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
function unavailableCommand(operation: WorkshopTavernBridgeOperation): () => Promise<never> {
  return () => Promise.reject(new WorkshopTavernBridgeTransportError(operation, 'unavailable'));
}
const SERVER_BRIDGE_CLIENT: WorkshopTavernBridgeClient = Object.freeze({
  connect: () => () => undefined,
  getSnapshot: () => UNAVAILABLE_STATE,
  getServerSnapshot: () => UNAVAILABLE_STATE,
  subscribe: () => () => undefined,
  captureSnapshot: unavailableCommand('capture'),
  prepareApply: unavailableCommand('prepare'),
  applyPrepared: unavailableCommand('apply'),
  cancelPrepared: unavailableCommand('cancel'),
  inspectInstallations: unavailableCommand('inspect'),
  prepareMaintenance: unavailableCommand('prepare-maintenance'),
  prepareReset: unavailableCommand('prepare-reset'),
  prepareGlobalReset: unavailableCommand('prepare-global-reset'),
  applyMaintenance: unavailableCommand('apply-maintenance'),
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
