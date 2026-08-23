'use client';

import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageCodec,
  type WorkshopTavernApplyPlanV1,
  type WorkshopTavernArtifactTransferV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import type { EmbedTheme } from '@daoyuan/catalog/embed/protocol/theme';

import {
  cancelGlobalTimeout,
  scheduleGlobalTimeout,
  type TimeoutCanceller,
  type TimeoutScheduler,
} from '@/platform/browser/timers';
import {
  WorkshopTavernBridgeActionError,
  WorkshopTavernSessionTerminatedError,
} from './workshop-preview-errors';
import {
  reportWorkshopTavernClientFailure,
  WorkshopTavernClientRuntimeError,
  type WorkshopTavernClientFailureOperation,
} from './tavern-console-diagnostics';

export { WorkshopTavernBridgeActionError } from './workshop-preview-errors';

const TAVERN_ACTION_TIMEOUT_MS = 20_000;
const TAVERN_CONNECTION_TIMEOUT_MS = 5_000;

export type WorkshopTavernBridgeState =
  | Readonly<{ status: 'unavailable' | 'connecting' }>
  | Readonly<{
    status: 'ready';
    releaseId: string;
    generation: number;
    dismissible: boolean;
    theme?: EmbedTheme;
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
    plan: WorkshopTavernApplyPlanV1,
    artifacts: readonly WorkshopTavernArtifactTransferV1[],
  ): Promise<WorkshopTavernPreparedApplyV1>;
  applyPrepared(
    previewId: string,
    onState?: (state: WorkshopTavernApplyStateV1) => void,
  ): Promise<WorkshopTavernApplyResultV1>;
  cancelPrepared(): Promise<void>;
  dismissModal(): void;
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
  state: 'preflight' | 'mutating' | 'verifying';
  dismissible: boolean;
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
  port: MessagePort;
  ready: boolean;
};

type ModalControl = Readonly<{
  attemptId: string;
  channelId: string;
  sessionNonce: string;
  dismissible: boolean;
}>;

type PendingActionBase = Readonly<{
  timer: ReturnType<typeof setTimeout>;
  reject(error: Error): void;
}>;

type PendingAction =
  | (PendingActionBase & Readonly<{
    kind: 'capture';
    resolve(snapshot: WorkshopTavernCapturedSnapshotV1): void;
  }>)
  | (PendingActionBase & Readonly<{
    kind: 'prepare';
    resolve(prepared: WorkshopTavernPreparedApplyV1): void;
  }>)
  | (PendingActionBase & Readonly<{
    kind: 'apply';
    resolve(result: WorkshopTavernApplyResultV1): void;
    onState?: (state: WorkshopTavernApplyStateV1) => void;
  }>)
  | (PendingActionBase & Readonly<{
    kind: 'cancel';
    resolve(): void;
  }>);

const UNAVAILABLE_STATE: WorkshopTavernBridgeState =
  Object.freeze({ status: 'unavailable' });
const CONNECTING_STATE: WorkshopTavernBridgeState =
  Object.freeze({ status: 'connecting' });

function randomActionId(): string {
  const bytes = new Uint8Array(18);
  globalThis.crypto.getRandomValues(bytes);
  return `action_${[...bytes]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;
}

function isExactHttpOrigin(value: string): boolean {
  try {
    const origin = new URL(value);
    return (origin.protocol === 'https:' || origin.protocol === 'http:')
      && origin.origin === value
      && origin.username === ''
      && origin.password === '';
  } catch {
    return false;
  }
}

export function createWorkshopTavernBridgeClient(options: Readonly<{
  targetWindow: WorkshopTavernWindowPort;
  createActionId?: () => string;
  setTimer?: TimeoutScheduler;
  clearTimer?: TimeoutCanceller;
}>): WorkshopTavernBridgeClient {
  const createActionId = options.createActionId ?? randomActionId;
  const setTimer = options.setTimer ?? scheduleGlobalTimeout;
  const clearTimer = options.clearTimer ?? cancelGlobalTimeout;
  const listeners = new Set<() => void>();
  const pendingActions = new Map<string, PendingAction>();
  let leases = 0;
  let state = UNAVAILABLE_STATE;
  let connection: Connection | null = null;
  let connectionTimer: ReturnType<typeof setTimeout> | null = null;
  let parentOrigin: string | null = null;
  let applyOutcomeUnknown = false;
  let modalControl: ModalControl | null = null;
  let connectionFailureReported = false;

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

  function rejectPending(): void {
    for (const pending of pendingActions.values()) {
      clearTimer(pending.timer);
      pending.reject(new WorkshopTavernSessionTerminatedError());
    }
    pendingActions.clear();
  }

  function cancelConnectionDeadline(): void {
    if (connectionTimer === null) return;
    clearTimer(connectionTimer);
    connectionTimer = null;
  }

  function discardAttempt(): void {
    connection?.port.close();
    connection = null;
  }

  function closeConnection(
    next: WorkshopTavernBridgeState = UNAVAILABLE_STATE,
  ): void {
    cancelConnectionDeadline();
    rejectPending();
    discardAttempt();
    publish(next);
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
      reportWorkshopTavernClientFailure(error, operation);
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

  function startConnectionDeadline(): void {
    cancelConnectionDeadline();
    connectionTimer = setTimer(() => {
      connectionTimer = null;
      if (state.status === 'connecting') {
        failConnection(
          'connection_deadline',
          new WorkshopTavernClientRuntimeError('connection-timeout'),
        );
      }
    }, TAVERN_CONNECTION_TIMEOUT_MS);
  }

  function invalidateUnknownApply(actionId: string): void {
    const pending = pendingActions.get(actionId);
    if (pending?.kind !== 'apply') return;
    pendingActions.delete(actionId);
    clearTimer(pending.timer);
    pending.reject(new WorkshopTavernBridgeActionError(
      'apply-outcome-unknown',
      true,
    ));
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
        new WorkshopTavernClientRuntimeError('port-message-invalid'),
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
    if (message.type === 'ready') {
      if (active.ready || message.actionId !== active.attemptId) {
        failConnection(
          'port_message_sequencing',
          new WorkshopTavernClientRuntimeError('port-message-out-of-order'),
        );
        return;
      }
      active.ready = true;
      cancelConnectionDeadline();
      modalControl = Object.freeze({
        attemptId: active.attemptId,
        channelId: active.channelId,
        sessionNonce: active.sessionNonce,
        dismissible: true,
      });
      publish({
        status: 'ready',
        releaseId: message.releaseId,
        generation: message.generation,
        dismissible: true,
      });
      return;
    }
    if (!active.ready || state.status !== 'ready') {
      failConnection(
        'port_message_sequencing',
        new WorkshopTavernClientRuntimeError('port-message-out-of-order'),
      );
      return;
    }
    if (message.type === 'session-invalidated') {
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
      publish({ ...state, theme: message.theme });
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
    if (!pending) return;
    if (message.type === 'apply-state') {
      if (pending.kind !== 'apply') {
        failConnection(
          'port_message_sequencing',
          new WorkshopTavernClientRuntimeError('port-message-out-of-order'),
        );
        return;
      }
      pending.onState?.({
        state: message.state,
        dismissible: message.dismissible,
      });
      return;
    }
    if (message.type === 'snapshot' && pending.kind === 'capture') {
      pendingActions.delete(message.actionId);
      clearTimer(pending.timer);
      pending.resolve(Object.freeze({
        snapshotId: message.snapshotId,
        snapshotBytes: message.snapshotBytes,
      }));
      return;
    }
    if (message.type === 'prepared' && pending.kind === 'prepare') {
      pendingActions.delete(message.actionId);
      clearTimer(pending.timer);
      pending.resolve({
        snapshotId: message.snapshotId,
        previewId: message.previewId,
        planHash: message.planHash,
      });
      return;
    }
    if (message.type === 'result' && pending.kind === 'apply') {
      pendingActions.delete(message.actionId);
      clearTimer(pending.timer);
      pending.resolve({
        sourceSnapshotId: message.sourceSnapshotId,
        snapshotId: message.snapshotId,
        snapshotBytes: message.snapshotBytes,
        partial: message.partial,
      });
      return;
    }
    if (message.type === 'failure') {
      pendingActions.delete(message.actionId);
      clearTimer(pending.timer);
      if (pending.kind === 'cancel' && message.code === 'cancelled') {
        pending.resolve();
      } else {
        pending.reject(new WorkshopTavernBridgeActionError(
          message.code,
          message.partial,
          message.diagnostic,
        ));
      }
      return;
    }
    failConnection(
      'port_message_sequencing',
      new WorkshopTavernClientRuntimeError('port-message-out-of-order'),
    );
  }

  function receiveWindowMessage(event: MessageEvent<unknown>): void {
    if (
      leases === 0
      || event.source !== options.targetWindow.parent
      || !isExactHttpOrigin(event.origin)
    ) {
      return;
    }
    const connectionIsLive = state.status === 'connecting'
      || connection !== null;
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
    if (applyOutcomeUnknown) {
      event.ports[0]?.close();
      return;
    }
    if (!decoded.success) {
      event.ports[0]?.close();
      failConnection(
        'window_message_decoding',
        new WorkshopTavernClientRuntimeError('window-message-invalid'),
      );
      return;
    }
    if (decoded.data.data.type !== 'ready') {
      event.ports[0]?.close();
      failConnection(
        'window_message_sequencing',
        new WorkshopTavernClientRuntimeError('window-message-out-of-order'),
      );
      return;
    }
    if (state.status !== 'connecting') {
      event.ports[0]?.close();
      failConnection(
        'window_message_sequencing',
        new WorkshopTavernClientRuntimeError('window-message-out-of-order'),
      );
      return;
    }
    const ready = decoded.data.data;
    parentOrigin ??= event.origin;
    discardAttempt();
    const port = event.ports[0];
    const attempt: Connection = {
      attemptId: ready.actionId,
      channelId: ready.channelId,
      sessionNonce: ready.sessionNonce,
      port,
      ready: false,
    };
    connection = attempt;
    port.addEventListener('message', (portEvent) => {
      receivePortMessage(attempt, portEvent);
    });
    port.addEventListener('messageerror', () => {
      if (connection === attempt) {
        failConnection(
          'port_messageerror',
          new WorkshopTavernClientRuntimeError('port-messageerror'),
        );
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
      || !isExactHttpOrigin(event.origin)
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
    parentOrigin = null;
    modalControl = null;
    closeConnection(UNAVAILABLE_STATE);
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
        parentOrigin,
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
        options.targetWindow.addEventListener('message', receiveWindowMessage);
        options.targetWindow.addEventListener(
          'messageerror',
          receiveWindowMessageError,
        );
        options.targetWindow.addEventListener('keydown', receiveKeyDown);
        options.targetWindow.addEventListener('pagehide', onPageHide);
        if (options.targetWindow.parent === options.targetWindow) {
          publish(UNAVAILABLE_STATE);
        } else {
          publish(CONNECTING_STATE);
          startConnectionDeadline();
        }
      }
      let connected = true;
      return () => {
        if (!connected) return;
        connected = false;
        leases -= 1;
        if (leases === 0) {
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
      const active = connection;
      if (!active || state.status !== 'ready') {
        return Promise.reject(new Error('Workshop Tavern controller is unavailable'));
      }
      const actionId = createActionId();
      return new Promise((resolve, reject) => {
        const timer = setTimer(() => {
          pendingActions.delete(actionId);
          reject(new Error('Workshop Tavern capture timed out'));
        }, TAVERN_ACTION_TIMEOUT_MS);
        pendingActions.set(actionId, {
          kind: 'capture',
          timer,
          resolve,
          reject,
        });
        active.port.postMessage(workshopTavernFrameMessageCodec.encode({
          source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
          channelId: active.channelId,
          sessionNonce: active.sessionNonce,
          type: 'capture-snapshot',
          actionId,
        }));
      });
    },
    prepareApply(
      plan: WorkshopTavernApplyPlanV1,
      artifacts: readonly WorkshopTavernArtifactTransferV1[],
    ): Promise<WorkshopTavernPreparedApplyV1> {
      const active = connection;
      if (!active || state.status !== 'ready') {
        return Promise.reject(new Error(
          'Workshop Tavern controller is unavailable',
        ));
      }
      const actionId = createActionId();
      return new Promise((resolve, reject) => {
        const timer = setTimer(() => {
          pendingActions.delete(actionId);
          reject(new Error('Workshop Tavern prepare timed out'));
        }, TAVERN_ACTION_TIMEOUT_MS);
        pendingActions.set(actionId, {
          kind: 'prepare',
          timer,
          resolve,
          reject,
        });
        const message = workshopTavernFrameMessageCodec.encode({
          source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
          channelId: active.channelId,
          sessionNonce: active.sessionNonce,
          type: 'prepare-apply',
          actionId,
          plan,
          artifacts: [...artifacts],
        });
        const transfer = artifacts.flatMap((artifact) => [
          artifact.releaseDocumentBytes.buffer,
          artifact.artifactBytes.buffer,
        ]).filter((buffer): buffer is ArrayBuffer => (
          buffer instanceof ArrayBuffer
        ));
        active.port.postMessage(message, transfer);
      });
    },
    applyPrepared(
      previewId: string,
      onState?: (state: WorkshopTavernApplyStateV1) => void,
    ): Promise<WorkshopTavernApplyResultV1> {
      const active = connection;
      if (!active || state.status !== 'ready') {
        return Promise.reject(new Error(
          'Workshop Tavern controller is unavailable',
        ));
      }
      const actionId = createActionId();
      return new Promise((resolve, reject) => {
        const timer = setTimer(() => {
          invalidateUnknownApply(actionId);
        }, TAVERN_ACTION_TIMEOUT_MS);
        pendingActions.set(actionId, {
          kind: 'apply',
          timer,
          resolve,
          reject,
          ...(onState ? { onState } : {}),
        });
        active.port.postMessage(workshopTavernFrameMessageCodec.encode({
          source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
          channelId: active.channelId,
          sessionNonce: active.sessionNonce,
          type: 'apply-prepared',
          actionId,
          previewId,
        }));
      });
    },
    cancelPrepared(): Promise<void> {
      const active = connection;
      if (!active || state.status !== 'ready') return Promise.resolve();
      const actionId = createActionId();
      return new Promise((resolve, reject) => {
        const timer = setTimer(() => {
          pendingActions.delete(actionId);
          reject(new Error('Workshop Tavern cancel timed out'));
        }, TAVERN_ACTION_TIMEOUT_MS);
        pendingActions.set(actionId, {
          kind: 'cancel',
          timer,
          resolve,
          reject,
        });
        active.port.postMessage(workshopTavernFrameMessageCodec.encode({
          source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
          channelId: active.channelId,
          sessionNonce: active.sessionNonce,
          type: 'cancel',
          actionId,
        }));
      });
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
  captureSnapshot: () => Promise.reject(new Error(
    'Workshop Tavern controller is unavailable',
  )),
  prepareApply: () => Promise.reject(new Error(
    'Workshop Tavern controller is unavailable',
  )),
  applyPrepared: () => Promise.reject(new Error(
    'Workshop Tavern controller is unavailable',
  )),
  cancelPrepared: () => Promise.resolve(),
  dismissModal: () => undefined,
});

export function getBrowserWorkshopTavernBridgeClient(): WorkshopTavernBridgeClient {
  if (typeof window === 'undefined') return SERVER_BRIDGE_CLIENT;
  browserClient ??= createWorkshopTavernBridgeClient({ targetWindow: window });
  return browserClient;
}

/**
 * Lazily owns one Tavern bridge lease for the current document. Route owners
 * intentionally receive no disposer: only pagehide ends this document-scoped
 * capability, including when the document enters the back-forward cache.
 */
export function activateBrowserWorkshopTavernBridgeForDocument(): void {
  if (typeof window === 'undefined' || browserDocumentLeaseRelease !== null) {
    return;
  }
  const targetWindow = window;
  const disconnect = getBrowserWorkshopTavernBridgeClient().connect();
  const release = () => {
    if (browserDocumentLeaseRelease !== release) return;
    browserDocumentLeaseRelease = null;
    targetWindow.removeEventListener('pagehide', release);
    disconnect();
  };
  browserDocumentLeaseRelease = release;
  targetWindow.addEventListener('pagehide', release);
}
