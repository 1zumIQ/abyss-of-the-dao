'use client';

import type {
  WorkshopTavernApplyPhaseV1,
  WorkshopTavernInstallationInspectionV1,
  WorkshopTavernMaintenanceRepairV1,
} from '@daoyuan/domain/tavern';

import type { PublishedCardManifest } from '@daoyuan/domain/card-manifest';
import { registeredCardByName } from '@daoyuan/content/versioning/cards';
import * as Effect from 'effect/Effect';

import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { WorkshopTavernBridgeActionError } from '@daoyuan/previewer/workshop/client/errors';
import {
  shouldReportWorkshopTavernActionError,
  type WorkshopTavernAction,
} from '@daoyuan/previewer/workshop/client/tavern-action-error';
import {
  activateBrowserWorkshopTavernBridgeForDocument,
  getBrowserWorkshopTavernBridgeClient,
  type WorkshopTavernBridgeClient,
  type WorkshopTavernBridgeState,
  type WorkshopTavernPreparedMaintenanceV1,
  type WorkshopTavernPreparedResetV1,
} from '@daoyuan/previewer/workshop/client/tavern-bridge';
import {
  describeWorkshopTavernClientFailure,
  reportWorkshopTavernClientFailure,
  workshopTavernClientFailureHandle,
  workshopTavernStateOutcome,
  type WorkshopLocalPreviewFailureDetails,
  type WorkshopTavernClientFailureOperation,
} from '@daoyuan/previewer/workshop/client/tavern-diagnostics';

export type WorkshopRepairIntent =
  | Readonly<{ kind: 'repair'; keepHandle: string | null }>
  | Readonly<{ kind: 'delete'; handle: string; worldbookName: string }>;
const RESET_INTENT = Object.freeze({ kind: 'reset' as const });

/** What the user asked to repair or reset; the UI presents the prepared plan by it. */
type WorkshopMaintenanceIntent = WorkshopRepairIntent | typeof RESET_INTENT;

/** A prepared plan with the intent it answers: a reset carries its own summary. */
type WorkshopPreparedMaintenance =
  | Readonly<{ intent: WorkshopRepairIntent; prepared: WorkshopTavernPreparedMaintenanceV1 }>
  | Readonly<{ intent: typeof RESET_INTENT; prepared: WorkshopTavernPreparedResetV1 }>;

type WorkshopPreparedReset = Extract<WorkshopPreparedMaintenance, Readonly<{ intent: typeof RESET_INTENT }>>;

/** Whether a prepared or applying plan is a reset, which carries its own counts. */
export function isWorkshopPreparedReset(prepared: WorkshopPreparedMaintenance): prepared is WorkshopPreparedReset {
  return prepared.intent.kind === 'reset';
}

/** The current card's manifest from the pinned Registry Index, or null when it has none. */
export type WorkshopCardManifestLoader = (coreVersion: string) => Promise<PublishedCardManifest | null>;

type WorkshopMaintenanceOperation =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'inspecting' }>
  | Readonly<{ status: 'preparing'; intent: WorkshopMaintenanceIntent }>
  | WorkshopPreparedMaintenance & Readonly<{ status: 'prepared' }>
  | WorkshopPreparedMaintenance & Readonly<{ status: 'applying'; phase: WorkshopTavernApplyPhaseV1 | null }>;

type WorkshopMaintenanceFailure = Readonly<{
  action: Extract<WorkshopTavernAction, 'inspect' | 'prepare-maintenance' | 'prepare-reset' | 'apply-maintenance'>;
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
    intent: WorkshopRepairIntent,
    repairs: readonly WorkshopTavernMaintenanceRepairV1[],
  ): Promise<void>;
  /** Prepares a reset of the current card, restoring its core when its manifest can be loaded. */
  prepareReset(loadCardManifest: WorkshopCardManifestLoader | undefined): Promise<void>;
  apply(): Promise<void>;
  /** Forgets a prepared repair locally; the host replaces it on the next action. */
  discardPrepared(): void;
  dismissFailure(): void;
}>;

const IDLE: WorkshopMaintenanceOperation = Object.freeze({ status: 'idle' });

/**
 * The inspected card's manifest from the pinned Registry Index. The host pins
 * it to the card it registers, so an unrecognized name or a missing manifest
 * only means the reset restores no core original.
 */
const currentCardManifest = Effect.fn('previewer.maintenance.reset-card-manifest')(function* (
  inspection: WorkshopTavernInstallationInspectionV1,
  loadCardManifest: WorkshopCardManifestLoader | undefined,
): Effect.fn.Return<PublishedCardManifest | undefined> {
  const coreVersion = registeredCardByName(inspection.currentCard.displayName)?.coreVersion;
  if (coreVersion === undefined || loadCardManifest === undefined) return undefined;
  return yield* portStep(() => loadCardManifest(coreVersion)).pipe(
    Effect.map((manifest) => manifest ?? undefined),
    // Reset is the recovery path when the Registry is unavailable, which the
    // Registry client reports itself: without the manifest the reset removes
    // Workshop artifacts alone and its summary says so.
    Effect.orElseSucceed(() => undefined),
  );
});
const UNAVAILABLE: WorkshopTavernBridgeState = Object.freeze({ status: 'unavailable' });

const FAILURE_OPERATIONS = {
  inspect: 'tavern_inspect_installations',
  'prepare-maintenance': 'tavern_prepare_maintenance',
  'prepare-reset': 'tavern_prepare_reset',
  'apply-maintenance': 'tavern_apply_maintenance',
} as const satisfies Record<WorkshopMaintenanceFailure['action'], WorkshopTavernClientFailureOperation>;

/** An inspection, preparation or apply is in flight; another may not start. */
function isWorking(operation: WorkshopMaintenanceOperation): boolean {
  return operation.status === 'inspecting' || operation.status === 'preparing' || operation.status === 'applying';
}

function sameBridgeSession(left: WorkshopTavernBridgeState, right: WorkshopTavernBridgeState): boolean {
  return left.status === 'ready'
    && right.status === 'ready'
    && left.releaseId === right.releaseId
    && left.generation === right.generation;
}

/**
 * Inspection and repair state for the Settings dialog. It outlives the
 * dialog so a repair in flight keeps its terminal, and it drops every handle
 * when the session changes, another mutation ends or the host accepts a cancel.
 */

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
    Effect.catchDefect(Effect.fail),
    Effect.catch((error) => Effect.sync(() => onFailure(error))),
    Effect.ensuring(Effect.sync(onSettled)),
  ));
}

export function createWorkshopTavernMaintenanceStore(
  bridge: WorkshopTavernBridgeClient,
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
    if (sameBridgeSession(state.bridge, next)) {
      publish({ bridge: next });
      return;
    }
    reset(next);
  }

  function fail(action: WorkshopMaintenanceFailure['action'], error: unknown): void {
    const operation = FAILURE_OPERATIONS[action];
    // A reported failure can also be sent on request, under the ID it was reported with.
    const reported = shouldReportWorkshopTavernActionError(error)
      && reportWorkshopTavernClientFailure(error, operation) !== null
      ? workshopTavernClientFailureHandle(error, operation)
      : null;
    const outcome = workshopTavernStateOutcome(error);
    publish({
      operation: IDLE,
      failure: Object.freeze({
        action,
        error,
        diagnostic: {
          ...describeWorkshopTavernClientFailure(error),
          failureId: reported?.failureId ?? null,
          occurredAt: reported?.occurredAt ?? Date.now(),
          upload: reported?.upload ?? null,
          operation,
          ...(outcome === null ? {} : { outcome }),
          ...(error instanceof WorkshopTavernBridgeActionError ? { hostEvidence: error.evidence } : {}),
          ...(state.bridge.status === 'ready' ? { hostRelease: state.bridge.releaseId } : {}),
        },
      }),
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
      const inspection = state.inspection;
      if (inspection === null || isWorking(state.operation)) return Promise.resolve();
      const current = ++generation;
      publish({ operation: Object.freeze({ status: 'preparing', intent }), failure: null, completed: null });
      return runBridgeCall(() => bridge.prepareMaintenance(inspection.inspectionId, repairs), (prepared) => {
        if (current !== generation) return;
        publish({ operation: Object.freeze({ status: 'prepared', intent, prepared }) });
      }, (error) => {
        if (current !== generation) return;
        fail('prepare-maintenance', error);
      });
    },
    prepareReset(loadCardManifest): Promise<void> {
      const inspection = state.inspection;
      if (inspection === null || isWorking(state.operation)) return Promise.resolve();
      const current = ++generation;
      publish({ operation: Object.freeze({ status: 'preparing', intent: RESET_INTENT }), failure: null, completed: null });
      return runBridgeCall(() => runPromise(currentCardManifest(inspection, loadCardManifest).pipe(
        Effect.flatMap((cardManifest) => portStep(() => bridge.prepareReset(inspection.inspectionId, cardManifest))),
      )), (prepared) => {
        if (current !== generation) return;
        publish({ operation: Object.freeze({ status: 'prepared', intent: RESET_INTENT, prepared }) });
      }, (error) => {
        if (current !== generation) return;
        fail('prepare-reset', error);
      });
    },
    apply(): Promise<void> {
      const operation = state.operation;
      if (operation.status !== 'prepared') return Promise.resolve();
      const { status: _status, ...prepared } = operation;
      const { intent } = prepared;
      const session = state.bridge;
      const current = ++generation;
      publish({ operation: Object.freeze({ ...prepared, status: 'applying', phase: null }) });
      return runBridgeCall(() => bridge.applyMaintenance(prepared.prepared.previewId, prepared.prepared.planHash, ({ state: phase }) => {
        if (current !== generation) return;
        publish({ operation: Object.freeze({ ...prepared, status: 'applying', phase }) });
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
        if (!sameBridgeSession(session, bridge.getSnapshot())) reset(bridge.getSnapshot());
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
