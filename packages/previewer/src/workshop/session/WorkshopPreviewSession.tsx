'use client';

import { injectionId } from '@daoyuan/content/workshop-identity';
import { WorkshopPreviewContext, WorkshopPreviewClientContext, WorkshopPreviewPackageStoreContext, WorkshopPreviewMigrationContext,
  WorkshopPreviewInstallationDeletionContext,
  type WorkshopPreviewMigration, type WorkshopPreviewMigrationOutcome,
  type WorkshopPreviewInstallationDeletion, type WorkshopPreviewInstallationDeletionMode, type WorkshopPreviewInstallationDeletionOutcome,
  type WorkshopPreviewRepairOutcome, type WorkshopPreviewPackageIntent, type WorkshopPreviewPackageIntentCommandState, type WorkshopPreviewActions, type WorkshopPreviewTavernState, type WorkshopLocalPreviewDetailsClient, type WorkshopPreviewContextValue, type WorkshopPreviewRegistryAvailability, type WorkshopPreviewClient, type WorkshopPreviewPackageStoreSnapshot
} from './WorkshopPreviewContexts';
export type { WorkshopPreviewRepairOutcome, WorkshopPreviewPackageIntent, WorkshopPreviewActions, WorkshopPreviewContextValue, WorkshopPreviewClient, WorkshopPreviewMigration, WorkshopPreviewMigrationOutcome, WorkshopPreviewInstallationDeletion, WorkshopPreviewInstallationDeletionOutcome } from './WorkshopPreviewContexts';

import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { useEffectRunner } from '@daoyuan/effect-kit/react';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as Result from 'effect/Result';
import { samePackageIntent, type PackageIntentCommand } from '@daoyuan/previewer/domain/package-intent';
import type { WorkshopMigrationHandoff } from '@daoyuan/previewer/workshop/client/migration-handoff';
import type { WorkshopInstallationDeletionHandoff } from '@daoyuan/previewer/workshop/client/installation-deletion-handoff';
import type {
  WorkshopPreviewSession,
} from '@daoyuan/previewer/workshop/client/session';
import {
  WorkshopPreviewActionSupersededError,
  WorkshopPreviewBootstrapError,
  WorkshopPreviewSessionTerminatedError,
} from '@daoyuan/previewer/workshop/client/errors';
import {
  localPreviewClosureWatermarksV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import type {
  WorkshopPreviewWorkerViewState,
} from '@daoyuan/previewer/worker/protocol';
import {
  emptyPreviewState,
} from '@daoyuan/previewer/view-model/empty-projection';
import {
  reportWorkshopClientFailure,
  reportWorkshopClientWatermark,
  workshopClientFailureHandle,
  type WorkshopClientFailureHandle,
} from '@daoyuan/workshop-observability/browser-reporter';
import {
  createWorkshopPreviewPackageSelection,
  emptyWorkshopPreviewPackageSelection,
  equalWorkshopPreviewPackageSelection,
  type WorkshopPreviewPackageSelection,
} from './package-selection';
import {
  classifyWorkshopPreviewFailure,
  type WorkshopPreviewFailureUi,
  type WorkshopPreviewUiError,
} from './failure-policy';
import { presentWorkshopPreviewUiMessage, type WorkshopPreviewRegistryFailurePresenter } from './failure-messages';

import {
  INITIAL_TAVERN_STATE,
  WorkshopTavernApplyController,
  type WorkshopPreviewArtifactAuthorizationPort,
} from './tavern-apply-controller';

export type { WorkshopPreviewArtifactAuthorizationPort };
export type { WorkshopPreviewPackageSelection };


type WorkshopPreviewSessionPort = Pick<WorkshopPreviewSession,
  | 'getSnapshot' | 'getRevision' | 'getRegistrySnapshotSource' | 'subscribe' | 'connect' | 'dispose' | 'start'
  | 'importCardFile' | 'importCardBytes' | 'importTavernSnapshot'
  | 'setPackageIntent' | 'setPackageIntents' | 'repair' | 'undo' | 'resetChanges'
  | 'applyDirectSwitch' | 'applyPackageContent' | 'restoreReplacementTargets'
  | 'createTavernApplyPlan' | 'loadLocalPreviewNodeDetail' | 'loadLocalPreviewEntryContentDetail'
>;

export type WorkshopPreviewSessionFactory =
  () => WorkshopPreviewSessionPort | Promise<WorkshopPreviewSessionPort>;


type WorkshopPreviewPageLifecycleTarget = Readonly<{
  addEventListener(
    type: 'pagehide',
    listener: (event: PageTransitionEvent) => void,
  ): void;
  removeEventListener(
    type: 'pagehide',
    listener: (event: PageTransitionEvent) => void,
  ): void;
}>;

const INITIAL_PREVIEW_STATE = emptyPreviewState('initializing');

type WorkshopPreviewReactSnapshot = Readonly<{
  state: WorkshopPreviewWorkerViewState;
  revision: number;
  registry: WorkshopPreviewRegistryAvailability;
  actionError: WorkshopPreviewUiError | null;
  tavern: WorkshopPreviewTavernState;
}>;

type ActivePackageIntentCommand = Readonly<{
  packageIds: readonly string[];
}>;

/** The bridge session a Settings handoff was decided in. */
type WorkshopPreviewHandoffSession = Pick<WorkshopMigrationHandoff, 'bridgeReleaseId' | 'bridgeGeneration'>;

type WorkshopPreviewHandoffBlocked = Extract<WorkshopPreviewMigrationOutcome, { status: 'blocked' }>;

type WorkshopPreviewHandoffCard = NonNullable<WorkshopPreviewWorkerViewState['card']>;

/**
 * A command that failed against a card the Worker has since replaced: the
 * Worker discarded that card's plan, so the command has nothing to retry and
 * its package-local controls start over.
 */
function retiredPackageCommandState(
  state: WorkshopPreviewPackageIntentCommandState,
): WorkshopPreviewPackageIntentCommandState {
  return {
    lastIntent: null,
    status: 'idle',
    successToken: state.successToken + 1,
  };
}


const IDLE_REGISTRY_AVAILABILITY: WorkshopPreviewRegistryAvailability =
  Object.freeze({
    status: 'idle',
    source: null,
    error: null,
  });


const INITIAL_REACT_SNAPSHOT: WorkshopPreviewReactSnapshot = Object.freeze({
  state: INITIAL_PREVIEW_STATE,
  revision: 0,
  registry: IDLE_REGISTRY_AVAILABILITY,
  actionError: null,
  tavern: INITIAL_TAVERN_STATE,
});
const INITIAL_PACKAGE_COMMAND_STATE: WorkshopPreviewPackageIntentCommandState =
  Object.freeze({
    lastIntent: null,
    status: 'idle',
    successToken: 0,
  });
const INITIAL_SERVER_PACKAGE_SNAPSHOT: WorkshopPreviewPackageStoreSnapshot =
  Object.freeze({
    selection: emptyWorkshopPreviewPackageSelection(false),
    command: INITIAL_PACKAGE_COMMAND_STATE,
  });


/**
 * Resumes once the microtasks the caller's task already queued have run, as a
 * `Promise.resolve().then` continuation did.
 */
const afterCallerTask: Effect.Effect<void> = Effect.callback<void>((resume) => {
  queueMicrotask(() => {
    resume(Effect.void);
  });
});

class WorkshopPreviewReactStore {
  readonly #createSession: WorkshopPreviewSessionFactory;
  readonly #lifecycleTarget: WorkshopPreviewPageLifecycleTarget | null;
  readonly #listeners = new Set<() => void>();
  readonly #packageListeners = new Map<string, Set<() => void>>();
  readonly #packageCommandStates = new Map<
    string,
    WorkshopPreviewPackageIntentCommandState
  >();
  readonly #packageSnapshots = new Map<
    string,
    WorkshopPreviewPackageStoreSnapshot
  >();
  #actionGeneration = 0;
  #activePackageCommand: ActivePackageIntentCommand | null = null;
  #documentActive = true;
  #mounted = false;
  #pageActive = false;
  #mountGeneration = 0;
  #session: WorkshopPreviewSessionPort | null = null;
  #sessionFiber: Fiber.Fiber<WorkshopPreviewSessionPort, unknown> | null = null;
  #disconnectSession: (() => void) | null = null;
  #unsubscribeSession: (() => void) | null = null;
  #snapshot = INITIAL_REACT_SNAPSHOT;
  #reportedProfileWatermarks = new Set<string>();
  #packageSelections = new Map<string, WorkshopPreviewPackageSelection>();
  #unsupportedCard = false;
  /** Holds while the Worker keeps the card read the deletion removed everything from. */
  #installationDeletion: Readonly<{ baseline: number; mode: WorkshopPreviewInstallationDeletionMode }> | null = null;
  readonly #tavern: WorkshopTavernApplyController<WorkshopPreviewSessionPort>;
  readonly actions: WorkshopPreviewActions;
  readonly localDetails: WorkshopLocalPreviewDetailsClient;
  readonly migration: WorkshopPreviewMigration;
  readonly installationDeletion: WorkshopPreviewInstallationDeletion;

  constructor(
    createSession: WorkshopPreviewSessionFactory,
    artifactAuthorization: WorkshopPreviewArtifactAuthorizationPort | null,
    lifecycleTarget: WorkshopPreviewPageLifecycleTarget | null,
    reportingAvailable: boolean,
    runner: EffectRunner,
  ) {
    this.#createSession = createSession;
    this.#lifecycleTarget = lifecycleTarget;
    this.#tavern = new WorkshopTavernApplyController({
      isActive: () => this.#mounted && this.#pageActive,
      isDocumentActive: () => this.#documentActive,
      getSession: () => this.#getSession(),
      currentSession: () => this.#session,
      isSessionWritable: (session) => this.#isSessionWritable(session),
      clearActionError: () => this.#setActionError(null),
      reportFailure: (error, operation) => this.#reportFailure(error, operation),
      publish: (tavern) => {
        this.#snapshot = Object.freeze({ ...this.#snapshot, tavern });
        this.#notify();
      },
      installationDeletion: () => (
        this.#installationDeletion?.baseline === this.#snapshot.state.baseline
          ? this.#installationDeletion.mode
          : null
      ),
    }, artifactAuthorization, reportingAvailable, runner);
    this.actions = Object.freeze({
      activateTavernBridge: () => this.#tavern.activateBridge(),
      start: () => this.#runAction('start', (session) => session.start()),
      importCardFile: (file) => {
        this.#tavern.clearSnapshot();
        return this.#runAction(
          'import_card',
          (session) => session.importCardFile(file),
        );
      },
      captureTavernSnapshot: () => this.#tavern.capture(),
      setPackageIntent: (packageId, intent) => this.#runAction(
        'set_package_intent',
        (session) => session.setPackageIntent(packageId, intent),
      ),
      repair: () => this.#runRepairAction(),
      undo: () => this.#runAction('undo', (session) => session.undo()),
      resetChanges: () => this.#runAction(
        'reset_changes',
        (session) => session.resetChanges(),
      ),
      applyDirectSwitch: (action) => this.#runAction(
        'apply_direct_switch',
        (session) => session.applyDirectSwitch(action),
      ),
      applyPackageContent: (packageId, version, operation) => this.#runAction(
        'apply_package_content',
        (session) => session.applyPackageContent(
          packageId,
          version,
          operation,
        ),
      ),
      restoreReplacementTargets: (targets) => this.#runAction(
        'restore_replacement_targets',
        (session) => session.restoreReplacementTargets(targets),
      ),
      prepareTavernApply: () => this.#tavern.prepare(),
      applyTavernPrepared: (previewId) => this.#tavern.apply(previewId),
      cancelTavernPrepared: () => this.#tavern.cancel(),
    });
    this.migration = Object.freeze({
      migratePackages: (handoff) => this.#migratePackages(handoff),
    });
    this.installationDeletion = Object.freeze({
      deleteInstallation: (handoff) => this.#deleteInstallation(handoff),
    });
    this.localDetails = Object.freeze({
      loadNode: (input, options) => runPromise(Effect.flatMap(
        this.#currentSession(),
        (session) => awaitPort(session.loadLocalPreviewNodeDetail(input, options)),
      )),
      loadEntryContent: (input, options) => runPromise(Effect.flatMap(
        this.#currentSession(),
        (session) => awaitPort(session.loadLocalPreviewEntryContentDetail(
          input,
          options,
        )),
      )),
    });
  }

  readonly getSnapshot = (): WorkshopPreviewReactSnapshot => this.#snapshot;

  readonly getServerSnapshot = (): WorkshopPreviewReactSnapshot => (
    INITIAL_REACT_SNAPSHOT
  );

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getPackageSelections = (): ReadonlyMap<string, WorkshopPreviewPackageSelection> => this.#packageSelections;

  #getPackageSelection(packageId: string): WorkshopPreviewPackageSelection {
    return this.#packageSelections.get(packageId)
      ?? emptyWorkshopPreviewPackageSelection(this.#unsupportedCard);
  }

  #getPackageCommandState(
    packageId: string,
  ): WorkshopPreviewPackageIntentCommandState {
    return this.#packageCommandStates.get(packageId)
      ?? INITIAL_PACKAGE_COMMAND_STATE;
  }

  getPackageSnapshot(packageId: string): WorkshopPreviewPackageStoreSnapshot {
    const cached = this.#packageSnapshots.get(packageId);
    if (cached) return cached;
    const snapshot = Object.freeze({
      selection: this.#getPackageSelection(packageId),
      command: this.#getPackageCommandState(packageId),
    });
    this.#packageSnapshots.set(packageId, snapshot);
    return snapshot;
  }

  getServerPackageSnapshot(
    _packageId: string,
  ): WorkshopPreviewPackageStoreSnapshot {
    return INITIAL_SERVER_PACKAGE_SNAPSHOT;
  }

  subscribePackage(
    packageId: string,
    listener: () => void,
  ): () => void {
    let listeners = this.#packageListeners.get(packageId);
    if (!listeners) {
      listeners = new Set();
      this.#packageListeners.set(packageId, listeners);
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size !== 0) return;
      this.#packageListeners.delete(packageId);
      if (
        !this.#packageSelections.has(packageId)
        && !this.#packageCommandStates.has(packageId)
      ) {
        this.#packageSnapshots.delete(packageId);
      }
    };
  }

  retryPackageIntent(packageId: string): Promise<boolean> {
    const current = this.#getPackageCommandState(packageId);
    if (current.status !== 'failed' || current.lastIntent === null) {
      return Promise.resolve(false);
    }
    return this.executePackageIntentCommand(packageId, current.lastIntent);
  }

  executePackageIntentCommand(
    packageId: string,
    intent: WorkshopPreviewPackageIntent,
  ): Promise<boolean> {
    return this.#runPackageIntentCommand(packageId, intent);
  }

  readonly #onPageHide = (_event: PageTransitionEvent): void => {
    this.#documentActive = false;
    this.#pageActive = false;
    this.#actionGeneration += 1;
    this.#tavern.invalidate({ clearSnapshot: true });
    this.#tavern.releaseBridge();
  };

  connect(): () => void {
    this.#mounted = true;
    this.#pageActive = this.#documentActive;
    this.#mountGeneration += 1;
    this.#lifecycleTarget?.addEventListener('pagehide', this.#onPageHide);
    if (this.#session && !this.#disconnectSession) {
      this.#disconnectSession = this.#session.connect();
    }
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.#mounted = false;
      this.#pageActive = false;
      const unmountGeneration = ++this.#mountGeneration;
      this.#lifecycleTarget?.removeEventListener('pagehide', this.#onPageHide);
      this.#actionGeneration += 1;
      this.#tavern.invalidate({ clearSnapshot: true });
      this.#tavern.releaseBridge();
      this.#disconnectSession?.();
      this.#disconnectSession = null;
      globalThis.queueMicrotask(() => {
        if (
          !this.#mounted
          && this.#mountGeneration === unmountGeneration
        ) {
          this.#disposeSession();
        }
      });
    };
  }


  #getSession(): Promise<WorkshopPreviewSessionPort> {
    if (this.#session) return Promise.resolve(this.#session);
    return runPromise(this.#currentSession());
  }

  /** The mounted session, or the one being created, which every caller joins. */
  #currentSession(): Effect.Effect<WorkshopPreviewSessionPort, unknown> {
    return Effect.suspend(() => {
      if (this.#session) return Effect.succeed(this.#session);
      return Fiber.join(this.#sessionFiber ?? this.#forkSessionCreation());
    });
  }

  /** A failed creation is forgotten, so the next caller creates another. */
  #forkSessionCreation(): Fiber.Fiber<WorkshopPreviewSessionPort, unknown> {
    const creation = Effect.gen({ self: this }, function* () {
      // Creation starts after the caller's task, as the provider mounts first.
      yield* afterCallerTask;
      const session = yield* Effect.try({
        try: () => this.#createSession(),
        catch: (error) => error,
      }).pipe(
        Effect.flatMap(awaitPort),
        Effect.mapError((error) => (
          error instanceof WorkshopPreviewBootstrapError
            ? error
            : new WorkshopPreviewBootstrapError('session-create', {
              cause: error,
            })
        )),
      );
      if (
        !this.#mounted
        || !this.#pageActive
        || this.#sessionFiber !== fiber
      ) {
        session.dispose();
        return yield* Effect.fail(new WorkshopPreviewSessionTerminatedError());
      }
      return yield* Effect.try({
        try: () => this.#adoptSession(session),
        catch: (error) => error,
      });
    });
    // Every caller joins the fiber and receives its failure.
    const fiber: Fiber.Fiber<WorkshopPreviewSessionPort, unknown> = fork(creation, {
      onFailure: () => undefined,
    });
    this.#sessionFiber = fiber;
    fiber.addObserver((exit) => {
      if (Exit.isFailure(exit) && this.#sessionFiber === fiber) {
        this.#sessionFiber = null;
      }
    });
    return fiber;
  }

  #adoptSession(session: WorkshopPreviewSessionPort): WorkshopPreviewSessionPort {
    try {
      this.#session = session;
      // The water level is per worker session, not per mounted provider.
      this.#reportedProfileWatermarks.clear();
      this.#unsubscribeSession = session.subscribe(() => {
        const { changed, changedPackageIds } = this.#syncSnapshot();
        if (!this.#isSessionWritable(session)) {
          this.#invalidateTerminalSession();
        }
        this.#notifyPackages(changedPackageIds);
        if (changed) this.#notify();
      });
      this.#disconnectSession = session.connect();
      this.#sessionFiber = null;
      const { changed, changedPackageIds } = this.#syncSnapshot();
      if (!this.#isSessionWritable(session)) {
        this.#invalidateTerminalSession();
      }
      this.#notifyPackages(changedPackageIds);
      if (changed) this.#notify();
      return session;
    } catch (error) {
      this.#session = null;
      this.#unsubscribeSession?.();
      this.#unsubscribeSession = null;
      session.dispose();
      throw error;
    }
  }

  #syncSnapshot(): Readonly<{
    changed: boolean;
    changedPackageIds: readonly string[];
  }> {
    const session = this.#session;
    if (!session) return { changed: false, changedPackageIds: [] };
    const state = session.getSnapshot();
    const revision = session.getRevision();
    const registrySnapshotSource = session.getRegistrySnapshotSource();
    let registry = this.#snapshot.registry;
    if (
      registrySnapshotSource !== null
      && (
        registry.status !== 'available'
        || registry.source !== registrySnapshotSource
      )
    ) {
      registry = Object.freeze({
        status: 'available',
        source: registrySnapshotSource,
        error: null,
      });
    }
    if (
      this.#snapshot.state === state
      && this.#snapshot.revision === revision
      && this.#snapshot.registry === registry
    ) {
      return { changed: false, changedPackageIds: [] };
    }
    const changedPackageIds = this.#indexPackageSelections(state);
    if (state.baseline !== this.#snapshot.state.baseline) {
      for (const packageId of this.#retireFailedPackageCommands()) {
        changedPackageIds.add(packageId);
      }
    }
    this.#snapshot = Object.freeze({
      state,
      revision,
      registry,
      actionError: this.#snapshot.actionError,
      tavern: this.#snapshot.tavern,
    });
    this.#reportClosureWatermark(state);
    return { changed: true, changedPackageIds: [...changedPackageIds] };
  }

  /** Retires every failed command once the Worker accepts a replacement card. */
  #retireFailedPackageCommands(): readonly string[] {
    const retired: string[] = [];
    for (const [packageId, command] of this.#packageCommandStates) {
      if (command.status !== 'failed') continue;
      this.#packageCommandStates.set(
        packageId,
        Object.freeze(retiredPackageCommandState(command)),
      );
      this.#packageSnapshots.delete(packageId);
      retired.push(packageId);
    }
    return retired;
  }

  #indexPackageSelections(state: WorkshopPreviewWorkerViewState): Set<string> {
    const changed = new Set<string>();
    const unsupported = state.card?.status === 'unsupported-card';
    const packages = state.projection.packages;
    if (packages === this.#snapshot.state.projection.packages && unsupported === this.#unsupportedCard) return changed;

    const previous = this.#packageSelections;
    const next = new Map<string, WorkshopPreviewPackageSelection>();
    for (const projected of packages) {
      const { packageId } = projected;
      const prior = this.#getPackageSelection(packageId);
      const selection = createWorkshopPreviewPackageSelection(projected, unsupported);
      if (equalWorkshopPreviewPackageSelection(prior, selection)) next.set(packageId, prior);
      else {
        next.set(packageId, selection);
        changed.add(packageId);
      }
    }
    for (const id of previous.keys()) if (!next.has(id)) changed.add(id);
    if (unsupported !== this.#unsupportedCard) {
      for (const id of this.#packageListeners.keys()) changed.add(id);
    }
    if (changed.size > 0) this.#packageSelections = next;
    this.#unsupportedCard = unsupported;
    for (const id of changed) this.#packageSnapshots.delete(id);
    return changed;
  }

  #isSessionWritable(session: WorkshopPreviewSessionPort): boolean {
    const state = session.getSnapshot();
    return !state.readOnly
      && state.analysis.reason !== 'snapshot-expired'
      && state.analysis.reason !== 'ended-reload-required';
  }

  #invalidateTerminalSession(): void {
    this.#actionGeneration += 1;
    this.#tavern.invalidate({ clearSnapshot: true });
  }

  #assertActionCurrent(
    generation: number,
    session: WorkshopPreviewSessionPort,
  ): void {
    if (
      !this.#mounted
      || !this.#pageActive
      || this.#actionGeneration !== generation
      || this.#session !== session
      || !this.#isSessionWritable(session)
    ) {
      throw new WorkshopPreviewActionSupersededError();
    }
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }

  #setActionError(error: WorkshopPreviewUiError | null): void {
    if (this.#snapshot.actionError === error) return;
    this.#snapshot = Object.freeze({
      ...this.#snapshot,
      actionError: error,
    });
    this.#notify();
  }


  #setRegistryUnavailable(error: WorkshopPreviewUiError): void {
    this.#snapshot = Object.freeze({
      ...this.#snapshot,
      registry: Object.freeze({
        status: 'unavailable',
        source: null,
        error,
      }),
    });
    this.#notify();
  }

  #notifyPackages(packageIds: readonly string[]): void {
    for (const packageId of packageIds) {
      for (const listener of this.#packageListeners.get(packageId) ?? []) {
        listener();
      }
    }
  }

  #disposeSession(): void {
    this.#disconnectSession?.();
    this.#disconnectSession = null;
    this.#unsubscribeSession?.();
    this.#unsubscribeSession = null;
    this.#session?.dispose();
    this.#session = null;
  }

  /**
   * A check that is close to a client profile limit is worth knowing about
   * before it fails. Reported once per session per water level, with counters
   * only: no package, card or entry content ever enters the payload.
   */
  #reportClosureWatermark(state: WorkshopPreviewWorkerViewState): void {
    const usage = state.projection.closure;
    if (usage === null) return;
    const watermarks = localPreviewClosureWatermarksV1(usage);
    if (watermarks.length === 0) return;
    const key = [...watermarks].sort().join(',');
    if (this.#reportedProfileWatermarks.has(key)) return;
    this.#reportedProfileWatermarks.add(key);
    reportWorkshopClientWatermark({
      operation: 'local_preview_check',
      counters: {
        releases: usage.releases,
        entries: usage.entries,
        releaseDocumentBytes: usage.releaseDocumentBytes,
      },
    });
  }

  #reportFailure(
    error: unknown,
    operation: string,
  ): WorkshopPreviewFailureUi | null {
    const disposition = classifyWorkshopPreviewFailure(error);
    let failureId: string | null = null;
    let handle: WorkshopClientFailureHandle | null = null;
    if (disposition.report !== null) {
      const context = {
        ...(disposition.ui?.error.failureId ? { failureId: disposition.ui.error.failureId } : {}),
        subsystem: disposition.ui?.target === 'registry'
          ? 'registry'
          : 'session',
        operation: `local_preview_${operation}`,
        retryable: disposition.ui?.error.retryable,
        errorProjection: disposition.report.projection,
        ...(disposition.report.outcome === undefined ? {} : { outcome: disposition.report.outcome }),
      } as const;
      failureId = reportWorkshopClientFailure(error, context, {
        capture: disposition.report.error,
      });
      // The notice can send this failure on request; it shares the capture above.
      handle = workshopClientFailureHandle(error, context);
    }
    const failure = disposition.ui === null ? null : {
      ...disposition.ui,
      error: {
        ...disposition.ui.error,
        ...(disposition.ui.error.failureId || !failureId
          ? {}
          : { failureId }),
        ...(handle === null ? {} : { occurredAt: handle.occurredAt, upload: handle.upload }),
      },
    };
    if (failure?.target === 'registry' && this.#mounted && this.#pageActive) {
      // Registry capability belongs to the session lifetime, so a later action
      // must not suppress a Registry failure from an earlier in-flight action.
      this.#setRegistryUnavailable(failure.error);
    }
    return failure;
  }

  #handleFailure(
    error: unknown,
    operation: string,
    generation: number,
  ): void {
    const failure = this.#reportFailure(error, operation);
    if (
      failure?.target === 'action'
      && this.#mounted
      && this.#pageActive
      && this.#actionGeneration === generation
    ) {
      this.#setActionError(failure.error);
    }
  }


  #beginAction(): number {
    this.#cancelActivePackageCommand();
    this.#tavern.invalidateForPreviewAction();
    const generation = ++this.#actionGeneration;
    if (this.#mounted && this.#pageActive) this.#setActionError(null);
    return generation;
  }

  #runStartedAction(
    operationName: string,
    operation: (
      session: WorkshopPreviewSessionPort,
    ) => Promise<WorkshopPreviewWorkerViewState>,
    generation: number,
    onFailure?: (error: unknown) => void,
  ): Effect.Effect<boolean> {
    return Effect.gen({ self: this }, function* () {
      const session = yield* awaitPort(this.#getSession());
      this.#assertActionCurrent(generation, session);
      yield* awaitPort(operation(session));
      this.#assertActionCurrent(generation, session);
      return true;
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch((actionError) => Effect.sync(() => {
        if (onFailure) onFailure(actionError);
        else this.#handleFailure(actionError, operationName, generation);
        return false;
      })),
    );
  }

  #runAction(
    operationName: string,
    operation: (
      session: WorkshopPreviewSessionPort,
    ) => Promise<WorkshopPreviewWorkerViewState>,
  ): Promise<boolean> {
    return runPromise(Effect.suspend(() => this.#runStartedAction(
      operationName,
      operation,
      this.#beginAction(),
    )));
  }

  #runPackageIntentCommand(
    packageId: string,
    intent: WorkshopPreviewPackageIntent,
  ): Promise<boolean> {
    return runPromise(Effect.map(this.#runPackageIntentCommands(
      [{ packageId, intent }],
      'set_package_intent',
      (session) => session.setPackageIntent(packageId, intent),
      false,
    ), (settled) => settled?.[0] ?? false));
  }

  /**
   * Sends several package intents as one action, so the selection is solved
   * once. The Worker leaves out an intent it rejects; each package succeeds
   * when its selection afterwards shows its intent. Resolves to each
   * command's success, or null when the action was superseded or refused.
   */
  #runPackageIntentCommands(
    commands: readonly PackageIntentCommand[],
    operationName: string,
    operation: (
      session: WorkshopPreviewSessionPort,
    ) => Promise<WorkshopPreviewWorkerViewState>,
    // A batch succeeds even when the Worker leaves an intent out, so each
    // package is checked against its selection; a single intent throws.
    checkSelections: boolean,
    onFailure?: (error: unknown) => void,
  ): Effect.Effect<readonly boolean[] | null> {
    return Effect.suspend(() => this.#startPackageIntentCommands(
      commands,
      operationName,
      operation,
      checkSelections,
      onFailure,
    ));
  }

  #startPackageIntentCommands(
    commands: readonly PackageIntentCommand[],
    operationName: string,
    operation: (
      session: WorkshopPreviewSessionPort,
    ) => Promise<WorkshopPreviewWorkerViewState>,
    checkSelections: boolean,
    onFailure?: (error: unknown) => void,
  ): Effect.Effect<readonly boolean[] | null> {
    if (commands.length === 0) return Effect.succeed([]);
    if (commands.some(({ packageId }) => (
      this.#getPackageCommandState(packageId).status === 'pending'
    ))) {
      return Effect.succeed(null);
    }

    const baseline = this.#snapshot.state.baseline;
    const actionGeneration = this.#beginAction();
    const active = Object.freeze({
      packageIds: commands.map(({ packageId }) => packageId),
    });
    this.#activePackageCommand = active;
    for (const { packageId, intent } of commands) {
      this.#setPackageCommandState(packageId, {
        lastIntent: intent,
        status: 'pending',
        successToken: this.#getPackageCommandState(packageId).successToken,
      });
    }

    return Effect.map(this.#runStartedAction(
      operationName,
      operation,
      actionGeneration,
      onFailure,
    ), (succeeded) => this.#settlePackageIntentCommands(
      commands,
      active,
      actionGeneration,
      baseline,
      succeeded,
      checkSelections,
    ));
  }

  #settlePackageIntentCommands(
    commands: readonly PackageIntentCommand[],
    active: Readonly<{ packageIds: readonly string[] }>,
    actionGeneration: number,
    baseline: number,
    succeeded: boolean,
    checkSelections: boolean,
  ): readonly boolean[] | null {
    if (
      this.#activePackageCommand !== active
      || !this.#mounted
      || !this.#pageActive
      || this.#actionGeneration !== actionGeneration
    ) {
      return null;
    }

    this.#activePackageCommand = null;
    return commands.map(({ packageId, intent }) => {
      const applied = succeeded && (
        !checkSelections
        || samePackageIntent(this.#getPackageSelection(packageId).intent, intent)
      );
      const latest = this.#getPackageCommandState(packageId);
      // A Tavern read can replace the card while the command is in flight.
      const retired = !applied && this.#snapshot.state.baseline !== baseline;
      this.#setPackageCommandState(packageId, retired
        ? retiredPackageCommandState(latest)
        : {
          lastIntent: intent,
          status: applied ? 'idle' : 'failed',
          successToken: applied
            ? latest.successToken + 1
            : latest.successToken,
        });
      return applied;
    });
  }

  #cancelActivePackageCommand(): void {
    const active = this.#activePackageCommand;
    if (!active) return;
    this.#activePackageCommand = null;
    for (const packageId of active.packageIds) {
      const current = this.#getPackageCommandState(packageId);
      if (current.status !== 'pending') continue;
      this.#setPackageCommandState(packageId, {
        ...current,
        status: 'idle',
      });
    }
  }

  #setPackageCommandState(
    packageId: string,
    state: WorkshopPreviewPackageIntentCommandState,
  ): void {
    this.#packageCommandStates.set(packageId, Object.freeze(state));
    this.#packageSnapshots.delete(packageId);
    this.#notifyPackages([packageId]);
  }

  #isHandoffSession(handoff: WorkshopPreviewHandoffSession): boolean {
    const bridge = this.#snapshot.tavern.bridge;
    return bridge.status === 'ready'
      && bridge.releaseId === handoff.bridgeReleaseId
      && bridge.generation === handoff.bridgeGeneration;
  }

  /**
   * Reads the current card again for a Settings handoff, in the bridge
   * session it was decided in. Resolves to the card read, or to why the
   * handoff changes nothing.
   */
  #readHandoffCard(
    handoff: WorkshopPreviewHandoffSession,
  ): Effect.Effect<Readonly<{ status: 'read'; card: WorkshopPreviewHandoffCard }> | WorkshopPreviewHandoffBlocked, unknown> {
    return Effect.gen({ self: this }, function* () {
      const activated = yield* Effect.result(portStep(() => this.#tavern.activateBridge()));
      if (Result.isFailure(activated) || !this.#isHandoffSession(handoff)) {
        return { status: 'blocked', reason: 'session-changed' } as const;
      }
      // The page's own first read started after the handoff; the handoff joins it.
      const captured = yield* awaitPort(this.#tavern.captureCurrent());
      if (!this.#isHandoffSession(handoff)) return { status: 'blocked', reason: 'session-changed' } as const;
      const { card } = this.#snapshot.state;
      if (!captured || card === null) return {
        status: 'blocked',
        reason: 'read-failed',
        feedbackReported: this.#snapshot.tavern.operation.status === 'failed'
          || this.#snapshot.registry.status === 'unavailable',
      } as const;
      if (card.status === 'unsupported-card') return { status: 'blocked', reason: 'card-unsupported' } as const;
      return { status: 'read', card } as const;
    });
  }

  /**
   * Adds a migration source's manual packages to a freshly read card's
   * preview as one batch solved against this card's core
   * version. The user still reviews and applies them.
   */
  #migratePackages(
    handoff: WorkshopMigrationHandoff,
  ): Promise<WorkshopPreviewMigrationOutcome> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const read = yield* this.#readHandoffCard(handoff);
      if (read.status === 'blocked') return read;
      const { card } = read;
      // Keep versions and pins for packages already selected on the target.
      const removed = new Set(card.bundleControls?.bundles.filter(bundle => !bundle.installed && bundle.packageId !== injectionId).map(bundle => bundle.packageId));
      const members = new Set(card.bundleControls?.bundles.flatMap(bundle =>
        bundle.installed ? bundle.entries.map(entry => entry.entryId) : []));
      const switches = handoff.switches?.filter(({ entryId }) => members.has(entryId));
      const missing = handoff.packages.filter(({ packageId }) =>
        !removed.has(packageId) && !this.#getPackageSelection(packageId).proposed);
      const commands = missing.map(({ packageId }) => ({
        packageId, intent: { operation: 'add-unlocked' as const },
      }));
      let failure: WorkshopPreviewUiError | undefined;
      const settled = yield* this.#runPackageIntentCommands(
        commands,
        'migrate_packages',
        (session) => session.setPackageIntents(commands),
        true,
        (error) => {
          const reported = this.#reportFailure(error, 'migrate_packages');
          // Migration owns the batch's feedback; Registry failures still
          // update the session-wide availability through #reportFailure.
          if (reported?.target === 'action') failure = reported.error;
        },
      );
      const added: string[] = [];
      const failed: string[] = [];
      missing.forEach(({ displayName }, index) => {
        (settled?.[index] ? added : failed).push(displayName);
      });
      const dependencyConflict = commands.length > 0 && this.#snapshot.state.projection.overlay.items.some(
        item => item.code === 'DEPENDENCY_UNSATISFIABLE' || item.code === 'HARD_EXCLUSION_REQUIRED',
      );
      let switchPreview: boolean | undefined;
      if (switches) {
        if (!this.#isHandoffSession(handoff)) return { status: 'blocked', reason: 'session-changed' };
        switchPreview = settled !== null && !dependencyConflict && switches.length > 0
          && (yield* awaitPort(this.#runAction('migrate_switches', session =>
            session.applyDirectSwitch({ kind: 'migrate-switches', switches }))));
      }
      return { status: 'completed', added, failed, ...(failure ? { failure } : {}),
        ...(dependencyConflict && { dependencyConflict }), ...(switchPreview !== undefined && { switchPreview }) };
    }));
  }

  /**
   * Removes every extension and built-in DLC from a freshly read card's
   * preview as one batch, and marks the session as deleting the card's
   * installation for as long as the Worker keeps that read. The user still
   * reviews and saves; a save that then installs nothing also deletes the
   * Workshop worldbook.
   */
  #deleteInstallation(
    handoff: WorkshopInstallationDeletionHandoff,
  ): Promise<WorkshopPreviewInstallationDeletionOutcome> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const read = yield* this.#readHandoffCard(handoff);
      if (read.status === 'blocked') return read;
      this.#installationDeletion = Object.freeze({
        baseline: this.#snapshot.state.baseline,
        mode: Object.freeze({ worldbookName: handoff.worldbookName }),
      });
      // Selections list built-in DLCs, Workshop Injection among them, beside packages.
      const commands = [...this.#packageSelections]
        .filter(([, selection]) => selection.proposed)
        .map(([packageId]) => ({ packageId, intent: { operation: 'remove' as const } }));
      let failure: WorkshopPreviewUiError | undefined;
      const settled = yield* this.#runPackageIntentCommands(
        commands,
        'delete_installation',
        (session) => session.setPackageIntents(commands),
        true,
        (error) => {
          const reported = this.#reportFailure(error, 'delete_installation');
          // Deletion owns the batch's feedback, as migration does.
          if (reported?.target === 'action') failure = reported.error;
        },
      );
      const remaining = [...this.#packageSelections.values()].filter(({ proposed }) => proposed).length;
      return {
        status: 'completed',
        removed: settled?.filter(Boolean).length ?? 0,
        remaining,
        ...(failure ? { failure } : {}),
      } as const;
    }));
  }

  /**
   * The undo-depth delta between before and after an auto-resolve is the
   * visible-change signal: the Worker skips the undo frame for no-op commits
   * (visible state unchanged), so an unchanged depth means nothing was
   * adjustable this run.
   */
  #runRepairAction(): Promise<WorkshopPreviewRepairOutcome> {
    const generation = this.#beginAction();
    return runPromise(Effect.gen({ self: this }, function* () {
      const session = yield* awaitPort(this.#getSession());
      this.#assertActionCurrent(generation, session);
      const before = session.getSnapshot();
      yield* awaitPort(session.repair());
      this.#assertActionCurrent(generation, session);
      const after = session.getSnapshot();
      return after.undoDepth === before.undoDepth ? 'unchanged' as const : 'applied' as const;
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch((actionError) => Effect.sync(() => {
        this.#handleFailure(actionError, 'repair', generation);
        return 'failed' as const;
      })),
    ));
  }

}

type WorkshopPreviewSessionBoundaryProps = Readonly<{
  presentRegistryFailure: WorkshopPreviewRegistryFailurePresenter;
  children: ReactNode;
  createSession: WorkshopPreviewSessionFactory;
  artifactAuthorization?: WorkshopPreviewArtifactAuthorizationPort;
  reportingAvailable: boolean;
  lifecycleTarget?: WorkshopPreviewPageLifecycleTarget | null;
}>;

/** Internal injection seam used to verify the real session lifecycle. */
export function WorkshopPreviewSessionBoundary({
  children,
  presentRegistryFailure,
  createSession,
  artifactAuthorization,
  reportingAvailable,
  lifecycleTarget,
}: WorkshopPreviewSessionBoundaryProps) {
  const runner = useEffectRunner();
  const [store] = useState(() => new WorkshopPreviewReactStore(
    createSession,
    artifactAuthorization ?? null,
    lifecycleTarget === undefined
      ? (
          typeof window === 'undefined'
            ? null
            : window as unknown as WorkshopPreviewPageLifecycleTarget
        )
      : lifecycleTarget,
    reportingAvailable,
    runner,
  ));
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );

  useEffect(() => store.connect(), [store]);

  const presentMessage = useCallback<WorkshopPreviewContextValue['presentMessage']>(
    (message, locale) => presentWorkshopPreviewUiMessage(message, locale, presentRegistryFailure),
    [presentRegistryFailure],
  );
  const value = useMemo<WorkshopPreviewContextValue>(() => Object.freeze({
    presentMessage,
    actions: store.actions,
    actionError: snapshot.actionError,
    tavern: snapshot.tavern,
    localDetails: store.localDetails,
    revision: snapshot.revision,
    registry: snapshot.registry,
    state: snapshot.state,
  }), [snapshot, store, presentMessage]);
  const client = useMemo<WorkshopPreviewClient>(() => Object.freeze({
    actions: store.actions,
    localDetails: store.localDetails,
  }), [store]);

  return (
    <WorkshopPreviewPackageStoreContext.Provider value={store}>
      <WorkshopPreviewMigrationContext.Provider value={store.migration}>
        <WorkshopPreviewInstallationDeletionContext.Provider value={store.installationDeletion}>
          <WorkshopPreviewClientContext.Provider value={client}>
            <WorkshopPreviewContext.Provider value={value}>
              {children}
            </WorkshopPreviewContext.Provider>
          </WorkshopPreviewClientContext.Provider>
        </WorkshopPreviewInstallationDeletionContext.Provider>
      </WorkshopPreviewMigrationContext.Provider>
    </WorkshopPreviewPackageStoreContext.Provider>
  );
}

export function useWorkshopPreview(): WorkshopPreviewContextValue {
  const value = useContext(WorkshopPreviewContext);
  if (!value) {
    throw new Error(
      'useWorkshopPreview must be used within WorkshopPreviewProvider',
    );
  }
  return value;
}

export function useWorkshopPreviewClient(): WorkshopPreviewClient {
  const value = useContext(WorkshopPreviewClientContext);
  if (!value) {
    throw new Error(
      'useWorkshopPreviewClient must be used within WorkshopPreviewProvider',
    );
  }
  return value;
}

/** Null outside a Preview session, where no migration can be consumed. */
export function useWorkshopPreviewMigration(): WorkshopPreviewMigration | null {
  return useContext(WorkshopPreviewMigrationContext);
}

/** Null outside a Preview session, where no installation deletion can be consumed. */
export function useWorkshopPreviewInstallationDeletion(): WorkshopPreviewInstallationDeletion | null {
  return useContext(WorkshopPreviewInstallationDeletionContext);
}

type WorkshopPreviewPackageCommand = Readonly<{
  state: WorkshopPreviewPackageIntentCommandState;
  execute(intent: WorkshopPreviewPackageIntent): Promise<boolean>;
  retry(): Promise<boolean>;
}>;

type WorkshopPreviewPackage = Readonly<{
  selection: WorkshopPreviewPackageSelection;
  command: WorkshopPreviewPackageCommand;
}>;

export function useWorkshopPreviewPackageStore() {
  const store = useContext(WorkshopPreviewPackageStoreContext);
  if (!store) throw new Error('Package selectors require WorkshopPreviewProvider');
  return store;
}

export function useWorkshopPreviewPackage(
  packageId: string,
): WorkshopPreviewPackage {
  const store = useWorkshopPreviewPackageStore();
  const subscribe = useCallback(
    (listener: () => void) => store.subscribePackage(
      packageId,
      listener,
    ),
    [packageId, store],
  );
  const getSnapshot = useCallback(
    () => store.getPackageSnapshot(packageId),
    [packageId, store],
  );
  const getServerSnapshot = useCallback(
    () => store.getServerPackageSnapshot(packageId),
    [packageId, store],
  );
  const snapshot = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const execute = useCallback(
    (intent: WorkshopPreviewPackageIntent) => (
      store.executePackageIntentCommand(packageId, intent)
    ),
    [packageId, store],
  );
  const retry = useCallback(
    () => store.retryPackageIntent(packageId),
    [packageId, store],
  );
  return useMemo(() => Object.freeze({
    selection: snapshot.selection,
    command: Object.freeze({
      state: snapshot.command,
      execute,
      retry,
    }),
  }), [execute, retry, snapshot]);
}
