'use client';

import type {
  WorkshopTavernApplyPhaseV1,
  WorkshopTavernInstallationInspectionV1,
  WorkshopTavernMaintenanceRepairV1,
} from '@daoyuan/domain/tavern';

import * as Effect from 'effect/Effect';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { isSameBridgeSession } from '@daoyuan/previewer/workshop/client/bridge-session';
import type { WorkshopTavernMaintenanceOperation } from '@daoyuan/previewer/workshop/client/errors';
import {
  activateBrowserWorkshopTavernBridgeForDocument,
  getBrowserWorkshopTavernBridgeClient,
  type WorkshopTavernBridgeClient,
  type WorkshopTavernBridgeState,
  type WorkshopTavernPreparedMaintenanceV1,
  type WorkshopTavernPreparedResetV1,
  type WorkshopTavernPreparedGlobalResetV1,
} from '@daoyuan/previewer/workshop/client/tavern-bridge';
import {
  reportWorkshopTavernActionFailure,
  reportWorkshopTavernClientFailure,
  type WorkshopLocalPreviewFailureDetails,
} from '@daoyuan/previewer/workshop/client/tavern-diagnostics';

/** What the user asked to repair; the UI presents the prepared plan by it. */
export type WorkshopMaintenanceIntent =
  | Readonly<{ kind: 'repair'; keepHandle: string | null }>
  | Readonly<{ kind: 'delete'; handle: string; worldbookName: string }>
  | Readonly<{ kind: 'reset' }>
  | Readonly<{ kind: 'global-reset' }>;

type PreparedMaintenance =
  | WorkshopTavernPreparedMaintenanceV1
  | WorkshopTavernPreparedResetV1
  | WorkshopTavernPreparedGlobalResetV1;

type WorkshopMaintenanceOperation =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'inspecting' }>
  | Readonly<{ status: 'preparing'; intent: WorkshopMaintenanceIntent }>
  | Readonly<{
      status: 'prepared';
      intent: WorkshopMaintenanceIntent;
      prepared: PreparedMaintenance;
    }>
  | Readonly<{
      status: 'applying';
      intent: WorkshopMaintenanceIntent;
      prepared: PreparedMaintenance;
      phase: WorkshopTavernApplyPhaseV1 | null;
    }>;

type WorkshopMaintenanceFailure = Readonly<{
  action: WorkshopTavernMaintenanceOperation;
  error: unknown;
  diagnostic: WorkshopLocalPreviewFailureDetails;
}>;

export type WorkshopMaintenanceState = Readonly<{
  bridge: WorkshopTavernBridgeState;
  /** Null until inspected, and after anything that invalidated its handles. */
  inspection: WorkshopTavernInstallationInspectionV1 | null;
  operation: WorkshopMaintenanceOperation;
  failure: WorkshopMaintenanceFailure | null;
  /** The last repair that completed, until the next action. */
  completed: WorkshopMaintenanceIntent | null;
}>;

export type WorkshopMaintenanceStore = Readonly<{
  getSnapshot(): WorkshopMaintenanceState;
  subscribe(listener: () => void): () => void;
  /** Connects the store to the bridge once; it then lives as long as the document. */
  activate(): void;
  inspect(): Promise<void>;
  prepare(
    intent: WorkshopMaintenanceIntent,
    repairs: readonly WorkshopTavernMaintenanceRepairV1[],
  ): Promise<void>;
  /** Without a manifest, or when its read fails, the prepared reset restores no card core. */
  prepareReset(readManifest?: () => Promise<unknown>): Promise<void>;
  prepareGlobalReset(): Promise<void>;
  apply(): Promise<void>;
  /** Forgets a prepared repair locally; the host replaces it on the next action. */
  discardPrepared(): void;
  dismissFailure(): void;
}>;

const IDLE: WorkshopMaintenanceOperation = Object.freeze({ status: 'idle' });
const UNAVAILABLE: WorkshopTavernBridgeState = Object.freeze({ status: 'unavailable' });

/** An inspection, preparation or apply is in flight; another may not start. */
function isWorking(operation: WorkshopMaintenanceOperation): boolean {
  return operation.status === 'inspecting' || operation.status === 'preparing' || operation.status === 'applying';
}

/**
 * Runs a bridge command and hands its outcome to the store: `onSuccess`, or
 * `onFailure` when the command or `onSuccess` failed, then `onSettled`.
 */
function runBridgeCall<A>(
  call: () => Promise<A>,
  onSuccess: (value: A) => void,
  onFailure: (error: unknown) => void,
  onSettled: () => void = () => {},
): Promise<void> {
  return runPromise(Effect.try({ try: call, catch: (error) => error }).pipe(
    Effect.flatMap(awaitPort),
    Effect.flatMap((value) => Effect.sync(() => onSuccess(value))),
    // The store reports the failure it shows.
    failWithRecordedDefects,
    Effect.catch((error) => Effect.sync(() => onFailure(error))),
    Effect.ensuring(Effect.sync(onSettled)),
  ));
}

/**
 * Inspection and repair state for the Settings dialog. It outlives the
 * dialog so a repair in flight keeps its terminal, and it drops every handle
 * when the session changes, another mutation ends or the host accepts a cancel.
 */
export function createWorkshopTavernMaintenanceStore(
  bridge: Pick<WorkshopTavernBridgeClient,
    | 'getSnapshot' | 'subscribe' | 'subscribeMutationTerminals' | 'subscribeCancellations'
    | 'inspectInstallations' | 'prepareMaintenance' | 'prepareReset' | 'prepareGlobalReset' | 'applyMaintenance'
  >,
  options: Readonly<{ activateBridge?: () => void }> = {},
): WorkshopMaintenanceStore {
  const listeners = new Set<() => void>();
  let activated = false;
  let generation = 0;
  let state: WorkshopMaintenanceState = Object.freeze({
    bridge: UNAVAILABLE,
    inspection: null,
    operation: IDLE,
    failure: null,
    completed: null,
  });

  function publish(change: Partial<WorkshopMaintenanceState>): void {
    state = Object.freeze({ ...state, ...change });
    for (const listener of [...listeners]) listener();
  }

  function reset(bridgeState: WorkshopTavernBridgeState): void {
    generation += 1;
    publish({ bridge: bridgeState, inspection: null, operation: IDLE, completed: null });
  }

  function onBridgeState(): void {
    const next = bridge.getSnapshot();
    if (next === state.bridge) return;
    if (state.operation.status === 'applying') {
      // The apply owns its terminal; it settles before the session closes.
      publish({ bridge: next });
      return;
    }
    if (state.bridge.status === 'ready' && isSameBridgeSession(next, state.bridge)) {
      publish({ bridge: next });
      return;
    }
    reset(next);
  }

  function fail(action: WorkshopMaintenanceFailure['action'], error: unknown): void {
    publish({
      operation: IDLE,
      failure: Object.freeze({ action, error, diagnostic: reportWorkshopTavernActionFailure(error, action) }),
    });
  }

  /** Prepares one repair; a reply superseded by a newer action publishes nothing. */
  function startPreparation(
    intent: WorkshopMaintenanceIntent,
    action: WorkshopMaintenanceFailure['action'],
    call: () => Promise<PreparedMaintenance>,
  ): Promise<void> {
    if (isWorking(state.operation)) return Promise.resolve();
    const current = ++generation;
    publish({ operation: Object.freeze({ status: 'preparing', intent }), failure: null, completed: null });
    return runBridgeCall(call, (prepared) => {
      if (current !== generation) return;
      publish({ operation: Object.freeze({ status: 'prepared', intent, prepared }) });
    }, (error) => {
      if (current !== generation) return;
      fail(action, error);
    });
  }

  const store: WorkshopMaintenanceStore = Object.freeze({
    getSnapshot: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    activate(): void {
      if (activated) return;
      activated = true;
      options.activateBridge?.();
      const invalidateHandles = () => {
        // Our own apply publishes its verifying inspection when it settles.
        if (state.operation.status === 'applying') return;
        generation += 1;
        publish({
          inspection: null,
          operation: IDLE,
          failure: state.failure?.action === 'apply-maintenance' ? state.failure : null,
        });
      };
      bridge.subscribe(onBridgeState);
      bridge.subscribeMutationTerminals(invalidateHandles);
      bridge.subscribeCancellations(invalidateHandles);
      onBridgeState();
    },
    inspect(): Promise<void> {
      if (isWorking(state.operation)) return Promise.resolve();
      const current = ++generation;
      publish({ operation: Object.freeze({ status: 'inspecting' }), failure: null, completed: null });
      return runBridgeCall(() => bridge.inspectInstallations(), (inspection) => {
        if (current !== generation) return;
        publish({ inspection, operation: IDLE });
      }, (error) => {
        if (current !== generation) return;
        fail('inspect', error);
      });
    },
    prepare(intent, repairs): Promise<void> {
      const { inspection } = state;
      if (inspection === null) return Promise.resolve();
      return startPreparation(intent, 'prepare-maintenance', () => (
        bridge.prepareMaintenance(inspection.inspectionId, repairs)
      ));
    },
    prepareReset(readManifest): Promise<void> {
      const { inspection } = state;
      if (inspection === null) return Promise.resolve();
      return startPreparation({ kind: 'reset' }, 'prepare-reset', () => runPromise(Effect.gen(function* () {
        const manifest = readManifest === undefined ? undefined : yield* portStep(readManifest).pipe(
          failWithRecordedDefects,
          // Removing Workshop content needs no manifest; the prepared reset names the core it cannot restore.
          Effect.catch((error) => Effect.sync(() => {
            reportWorkshopTavernClientFailure(error, 'card_manifest_read');
            return undefined;
          })),
        );
        return yield* awaitPort(bridge.prepareReset(inspection.inspectionId, manifest));
      })));
    },
    prepareGlobalReset: () => startPreparation(
      { kind: 'global-reset' },
      'prepare-global-reset',
      () => bridge.prepareGlobalReset(),
    ),
    apply(): Promise<void> {
      const operation = state.operation;
      if (operation.status !== 'prepared') return Promise.resolve();
      const { intent, prepared } = operation;
      const session = state.bridge;
      const current = ++generation;
      publish({ operation: Object.freeze({ status: 'applying', intent, prepared, phase: null }) });
      return runBridgeCall(() => bridge.applyMaintenance(prepared.previewId, prepared.planHash, ({ state: phase }) => {
        if (current !== generation) return;
        publish({ operation: Object.freeze({ status: 'applying', intent, prepared, phase }) });
      }), (result) => {
        if (current !== generation) return;
        publish({ inspection: result.inspection, operation: IDLE, completed: intent });
      }, (error) => {
        if (current !== generation) return;
        // A failed or unknown repair discarded every handle with it.
        publish({ inspection: null });
        fail('apply-maintenance', error);
      }, () => {
        // A session change deferred while the apply ran takes effect now.
        const next = bridge.getSnapshot();
        if (session.status !== 'ready' || !isSameBridgeSession(next, session)) reset(next);
      });
    },
    discardPrepared(): void {
      if (state.operation.status !== 'prepared') return;
      generation += 1;
      publish({ operation: IDLE });
    },
    dismissFailure(): void {
      if (state.failure !== null) publish({ failure: null });
    },
  });
  return store;
}

let browserStore: WorkshopMaintenanceStore | null = null;

/** The document's one maintenance store, sharing the document's bridge lease. */
export function getBrowserWorkshopTavernMaintenanceStore(reportingAvailable: boolean): WorkshopMaintenanceStore {
  browserStore ??= createWorkshopTavernMaintenanceStore(
    getBrowserWorkshopTavernBridgeClient(reportingAvailable),
    { activateBridge: () => activateBrowserWorkshopTavernBridgeForDocument(reportingAvailable) },
  );
  return browserStore;
}
