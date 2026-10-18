'use client';

import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageCodec,
  type WorkshopTavernApplyPlanV1,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernFailureDiagnosticV2,
  type WorkshopTavernHostMessage,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

import {
  cancelGlobalTimeout,
  scheduleGlobalTimeout,
  type TimeoutCanceller,
  type TimeoutScheduler,
} from '@/platform/browser/timers';

const TAVERN_ACTION_TIMEOUT_MS = 20_000;

export type WorkshopTavernBridgeState =
  | Readonly<{ status: 'unavailable' | 'connecting' }>
  | Readonly<{
    status: 'ready';
    releaseId: string;
    generation: number;
  }>
  | Readonly<{
    status: 'invalidated';
    reason:
      | 'apply-outcome-unknown'
      | 'character-changed'
      | 'closed'
      | 'reloaded'
      | 'protocol';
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
  snapshotId: string;
  partial: false;
}>;

export class WorkshopTavernBridgeActionError extends Error {
  readonly code = 'WORKSHOP_TAVERN_BRIDGE_ACTION_FAILED' as const;

  constructor(
    readonly controllerCode:
      | Extract<
        WorkshopTavernHostMessage,
        { type: 'failure' }
      >['code']
      | 'apply-outcome-unknown',
    readonly partial: boolean,
    readonly diagnostic?: WorkshopTavernFailureDiagnosticV2,
  ) {
    super('Workshop Tavern controller action failed');
    this.name = 'WorkshopTavernBridgeActionError';
  }
}

type WorkshopTavernWindowPort = Pick<
  Window,
  'addEventListener' | 'removeEventListener' | 'location' | 'parent'
>;

type Connection = Readonly<{
  channelId: string;
  sessionNonce: string;
  port: MessagePort;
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
  let applyOutcomeUnknown = false;

  function publish(next: WorkshopTavernBridgeState): void {
    if (
      state.status === next.status
      && (
        state.status !== 'ready'
        || next.status !== 'ready'
        || (
          state.releaseId === next.releaseId
          && state.generation === next.generation
        )
      )
      && (
        state.status !== 'invalidated'
        || next.status !== 'invalidated'
        || state.reason === next.reason
      )
    ) {
      return;
    }
    state = Object.freeze(next);
    for (const listener of listeners) listener();
  }

  function rejectPending(message: string): void {
    for (const pending of pendingActions.values()) {
      clearTimer(pending.timer);
      pending.reject(new Error(message));
    }
    pendingActions.clear();
  }

  function closeConnection(
    next: WorkshopTavernBridgeState = UNAVAILABLE_STATE,
  ): void {
    rejectPending('Workshop Tavern session ended');
    connection?.port.close();
    connection = null;
    publish(next);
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
    closeConnection({
      status: 'invalidated',
      reason: 'apply-outcome-unknown',
    });
  }

  function receivePortMessage(event: MessageEvent<unknown>): void {
    const active = connection;
    if (!active) return;
    const decoded = workshopTavernHostMessageCodec.safeDecode(event.data);
    if (!decoded.success) {
      closeConnection({ status: 'invalidated', reason: 'protocol' });
      return;
    }
    const message = decoded.data.data;
    if (
      message.channelId !== active.channelId
      || message.sessionNonce !== active.sessionNonce
    ) {
      return;
    }
    if (message.type === 'ready') {
      publish({
        status: 'ready',
        releaseId: message.releaseId,
        generation: message.generation,
      });
      return;
    }
    if (message.type === 'session-invalidated') {
      closeConnection({
        status: 'invalidated',
        reason: message.reason,
      });
      return;
    }
    const pending = pendingActions.get(message.actionId);
    if (!pending) return;
    if (message.type === 'apply-state') {
      if (pending.kind !== 'apply') {
        closeConnection({ status: 'invalidated', reason: 'protocol' });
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
        snapshotId: message.snapshotId,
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
    closeConnection({ status: 'invalidated', reason: 'protocol' });
  }

  function receiveWindowMessage(event: MessageEvent<unknown>): void {
    if (
      applyOutcomeUnknown
      ||
      event.source !== options.targetWindow.parent
      || !isExactHttpOrigin(event.origin)
      || event.ports.length !== 1
    ) {
      return;
    }
    const decoded = workshopTavernHostMessageCodec.safeDecode(event.data);
    if (!decoded.success || decoded.data.data.type !== 'ready') return;
    const ready = decoded.data.data;
    closeConnection(CONNECTING_STATE);
    const port = event.ports[0];
    connection = Object.freeze({
      channelId: ready.channelId,
      sessionNonce: ready.sessionNonce,
      port,
    });
    port.addEventListener('message', receivePortMessage);
    port.start();
    port.postMessage(workshopTavernFrameMessageCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId: ready.channelId,
      sessionNonce: ready.sessionNonce,
      type: 'handshake',
      actionId: createActionId(),
    }));
  }

  function onPageHide(): void {
    closeConnection(UNAVAILABLE_STATE);
  }

  return Object.freeze({
    connect(): () => void {
      leases += 1;
      if (leases === 1) {
        applyOutcomeUnknown = false;
        options.targetWindow.addEventListener('message', receiveWindowMessage);
        options.targetWindow.addEventListener('pagehide', onPageHide);
        publish(
          options.targetWindow.parent === options.targetWindow
            ? UNAVAILABLE_STATE
            : CONNECTING_STATE,
        );
      }
      let connected = true;
      return () => {
        if (!connected) return;
        connected = false;
        leases -= 1;
        if (leases === 0) {
          options.targetWindow.removeEventListener('message', receiveWindowMessage);
          options.targetWindow.removeEventListener('pagehide', onPageHide);
          closeConnection(UNAVAILABLE_STATE);
          applyOutcomeUnknown = false;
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
