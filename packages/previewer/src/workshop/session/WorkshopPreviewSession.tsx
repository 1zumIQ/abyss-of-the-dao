'use client';

import { injectionId } from '@daoyuan/content/workshop-identity';
import { WorkshopPreviewContext, WorkshopPreviewClientContext, WorkshopPreviewPackageStoreContext, WorkshopPreviewMigrationContext,
  WorkshopPreviewDockContext, type WorkshopPreviewDockMemory,
  type WorkshopPreviewMigration, type WorkshopPreviewMigrationOutcome,
  type WorkshopPreviewMigrationSwitchResult, type WorkshopPreviewRepairOutcome, type WorkshopPreviewPackageIntent, type WorkshopPreviewPackageIntentCommandState, type WorkshopPreviewActions, type WorkshopPreviewTavernState, type WorkshopLocalPreviewDetailsClient, type WorkshopPreviewContextValue, type WorkshopPreviewRegistryAvailability, type WorkshopPreviewClient, type WorkshopPreviewPackageStoreSnapshot
} from './WorkshopPreviewContexts';
export type { WorkshopPreviewRepairOutcome, WorkshopPreviewPackageIntent, WorkshopPreviewActions, WorkshopPreviewContextValue, WorkshopPreviewClient, WorkshopPreviewMigration, WorkshopPreviewMigrationOutcome } from './WorkshopPreviewContexts';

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
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { fork, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import { samePackageIntent, type PackageIntentCommand } from '@daoyuan/previewer/domain/package-intent';
import { publishCapturedDirectoryInjection } from '@daoyuan/previewer/workshop/client/directory-injection-status';
import type { WorkshopMigrationHandoff } from '@daoyuan/previewer/workshop/client/migration-handoff';
import type {
  WorkshopPreviewLifecycleTarget,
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
import type { LocalPreviewActionResult } from '@daoyuan/previewer/view-model';
import { isSameBridgeSession } from '@daoyuan/previewer/workshop/client/bridge-session';
import { reportWorkshopClientWatermark } from '@daoyuan/workshop-observability/browser-reporter';
import {
  createWorkshopPreviewPackageSelection,
  emptyWorkshopPreviewPackageSelection,
  equalWorkshopPreviewPackageSelection,
  type WorkshopPreviewPackageSelection,
} from './package-selection';
import { reportWorkshopPreviewDetailFailure, reportWorkshopPreviewFailure } from './failure-details';
import type { WorkshopPreviewFailureUi, WorkshopPreviewUiError } from './failure-policy';
import { presentWorkshopPreviewUiMessage, type WorkshopPreviewRegistryFailurePresenter } from './failure-messages';

import {
  INITIAL_TAVERN_STATE,
  WorkshopTavernApplyController,
  type WorkshopPreviewArtifactAuthorizationPort,
} from './tavern-apply-controller';

export type { WorkshopPreviewArtifactAuthorizationPort };
export type { WorkshopPreviewPackageSelection };


type WorkshopPreviewSessionPort = Pick<WorkshopPreviewSession,
  | 'getSnapshot' | 'getRevision' | 'hasRegistrySnapshot' | 'subscribe' | 'connect' | 'dispose' | 'start'
  | 'importCardFile' | 'importTavernSnapshot'
  | 'setPackageIntent' | 'setPackageIntents' | 'repair' | 'undo' | 'resetChanges'
  | 'applyDirectSwitch' | 'applyPackageContent' | 'restoreReplacementTargets'
  | 'createTavernApplyPlan' | 'loadLocalPreviewNodeDetail' | 'loadLocalPreviewEntryContent'
  | 'loadLocalPreviewReplacementBody' | 'loadLocalPreviewRestoreChanges'
>;

export type WorkshopPreviewSessionFactory =
  () => WorkshopPreviewSessionPort | Promise<WorkshopPreviewSessionPort>;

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
  Object.freeze({ status: 'idle', error: null });
const AVAILABLE_REGISTRY: WorkshopPreviewRegistryAvailability =
  Object.freeze({ status: 'available', error: null });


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
  readonly #lifecycleTarget: WorkshopPreviewLifecycleTarget | null;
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
  readonly #tavern: WorkshopTavernApplyController<WorkshopPreviewSessionPort>;
  readonly actions: WorkshopPreviewActions;
  readonly localDetails: WorkshopLocalPreviewDetailsClient;
  readonly migration: WorkshopPreviewMigration;

  constructor(
    createSession: WorkshopPreviewSessionFactory,
    artifactAuthorization: WorkshopPreviewArtifactAuthorizationPort,
    lifecycleTarget: WorkshopPreviewLifecycleTarget | null,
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
      previewRevision: () => this.#snapshot.revision,
      reportFailure: (error, operation) => this.#reportFailure(error, operation),
      publish: (tavern) => {
        this.#snapshot = Object.freeze({ ...this.#snapshot, tavern });
        this.#notify();
      },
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
    this.localDetails = Object.freeze({
      loadNode: (input, options) => this.#withSession((session) => session.loadLocalPreviewNodeDetail(input, options)),
      loadEntryContent: (input, options) => this.#withSession((session) => session.loadLocalPreviewEntryContent(input, options)),
      loadReplacementBody: (input, options) => this.#withSession((session) => session.loadLocalPreviewReplacementBody(input, options)),
      loadRestoreChanges: (input, options) => this.#withSession((session) => session.loadLocalPreviewRestoreChanges(input, options)),
      reportFailure: reportWorkshopPreviewDetailFailure,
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

  readonly getCoreVersion = () => {
    const { card } = this.#snapshot.state;
    return card?.status === 'exact' ? card.coreVersion : null;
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

  #withSession<A>(use: (session: WorkshopPreviewSessionPort) => Promise<A>): Promise<A> {
    return runPromise(Effect.flatMap(this.#currentSession(), (session) => awaitPort(use(session))));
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
    // Details follow the projection. The session still fences actions and Apply by every request revision.
    const revision = this.#snapshot.state.projection === state.projection
      ? this.#snapshot.revision
      : session.getRevision();
    const registry = session.hasRegistrySnapshot() ? AVAILABLE_REGISTRY : this.#snapshot.registry;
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
    if (state.projection === this.#snapshot.state.projection && state.card?.status === this.#snapshot.state.card?.status) return changed;
    const updates = state.card?.status === 'exact'
      ? new Map(state.projection.graph.nodes.map(node => [node.ownerId, node.availableUpdateVersion]))
      : null;

    const previous = this.#packageSelections;
    const next = new Map<string, WorkshopPreviewPackageSelection>();
    for (const projected of packages) {
      const { packageId } = projected;
      const prior = this.#getPackageSelection(packageId);
      const selection = createWorkshopPreviewPackageSelection(projected, unsupported, updates ? updates.get(packageId) ?? null : undefined);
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
    // An expired or ended session is read-only too.
    return !session.getSnapshot().readOnly;
  }

  #invalidateTerminalSession(): void {
    this.#actionGeneration += 1;
    this.#tavern.invalidate({ clearSnapshot: true });
  }

  #requireActionCurrent(
    generation: number,
    session: WorkshopPreviewSessionPort,
  ): Effect.Effect<void, WorkshopPreviewActionSupersededError> {
    return Effect.suspend(() => (
      this.#mounted
      && this.#pageActive
      && this.#actionGeneration === generation
      && this.#session === session
      && this.#isSessionWritable(session)
        ? Effect.void
        : Effect.fail(new WorkshopPreviewActionSupersededError())
    ));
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
    const failure = reportWorkshopPreviewFailure(error, operation);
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
  ): Effect.Effect<LocalPreviewActionResult> {
    return Effect.gen({ self: this }, function* () {
      const session = yield* awaitPort(this.#getSession());
      yield* this.#requireActionCurrent(generation, session);
      yield* awaitPort(operation(session));
      yield* this.#requireActionCurrent(generation, session);
      return true;
    }).pipe(
      // The handler reports the failure it shows.
      failWithRecordedDefects,
      Effect.catch((actionError) => Effect.sync(() => {
        if (onFailure) onFailure(actionError);
        else this.#handleFailure(actionError, operationName, generation);
        return this.#actionGeneration === generation ? false : null;
      })),
    );
  }

  #runAction(
    operationName: string,
    operation: (
      session: WorkshopPreviewSessionPort,
    ) => Promise<WorkshopPreviewWorkerViewState>,
  ): Promise<LocalPreviewActionResult> {
    return runPromise(Effect.suspend(() => this.#runStartedAction(
      operationName,
      operation,
      this.#beginAction(),
    )));
  }

  executePackageIntentCommand(
    packageId: string,
    intent: WorkshopPreviewPackageIntent,
  ): Promise<LocalPreviewActionResult> {
    return runPromise(Effect.map(this.#runPackageIntentCommands(
      [{ packageId, intent }],
      'set_package_intent',
      (session) => session.setPackageIntent(packageId, intent),
      false,
    ), (settled) => settled?.[0] ?? null));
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
      succeeded === true,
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

  /**
   * Adds a migration source's manual packages to a freshly read card's
   * preview as one batch solved against this card's core
   * version. The user still reviews and applies them.
   */
  #migratePackages(
    handoff: WorkshopMigrationHandoff,
  ): Promise<WorkshopPreviewMigrationOutcome> {
    return runPromise(Effect.gen({ self: this }, function* () {
      yield* awaitPort(this.#tavern.activateBridge());
      return yield* this.#migrateActivatedPackages(handoff);
    }));
  }

  #migrateActivatedPackages(
    handoff: WorkshopMigrationHandoff,
  ): Effect.Effect<WorkshopPreviewMigrationOutcome, unknown> {
    return Effect.gen({ self: this }, function* () {
      if (!isSameBridgeSession(this.#snapshot.tavern.bridge, handoff.bridgeSession)) return { status: 'blocked', reason: 'session-changed' };
      // The page's own first read started after the handoff; migration joins it.
      const captured = yield* awaitPort(this.#tavern.captureCurrent());
      if (!isSameBridgeSession(this.#snapshot.tavern.bridge, handoff.bridgeSession)) return { status: 'blocked', reason: 'session-changed' };
      const { card } = this.#snapshot.state;
      if (!captured || card === null) return {
        status: 'blocked',
        reason: 'read-failed',
        feedbackReported: this.#snapshot.tavern.operation.status === 'failed'
          || this.#snapshot.registry.status === 'unavailable',
      };
      if (card.status === 'unsupported-card') return { status: 'blocked', reason: 'card-unsupported' };
      // Keep versions and pins for packages already selected on the target.
      const removed = new Set(card.bundleControls?.bundles.filter(bundle => !bundle.installed && bundle.packageId !== injectionId).map(bundle => bundle.packageId));
      const members = new Set(card.bundleControls?.bundles.flatMap(bundle =>
        bundle.installed ? bundle.entries.map(entry => entry.entryId) : []));
      const uninstalled: string[] = [];
      const present: string[] = [];
      const missing = handoff.packages.filter(({ packageId, displayName }) => {
        const settled = removed.has(packageId) ? uninstalled : this.#getPackageSelection(packageId).proposed ? present : null;
        settled?.push(displayName);
        return settled === null;
      });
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
      const refusals = new Map((settled === null ? [] : this.#snapshot.state.skippedIntents ?? [])
        .map(({ packageId, reason }) => [packageId, reason]));
      const added = missing.filter((_, index) => settled?.[index]).map(({ displayName }) => displayName);
      const failed = missing.filter((_, index) => !settled?.[index])
        .map(({ packageId, displayName }) => ({ packageId, displayName, reason: refusals.get(packageId) }));
      const dependencyConflict = commands.length > 0 && this.#snapshot.state.projection.overlay.items.some(
        item => item.code === 'DEPENDENCY_UNSATISFIABLE' || item.code === 'HARD_EXCLUSION_REQUIRED',
      );
      const outcome = { status: 'completed' as const, added, present, uninstalled, failed, dependencyConflict, ...(failure ? { failure } : {}) };
      if (!handoff.switches) return outcome;
      if (!isSameBridgeSession(this.#snapshot.tavern.bridge, handoff.bridgeSession)) return { status: 'blocked', reason: 'session-changed' };
      const switches = handoff.switches.filter(({ entryId }) => members.has(entryId));
      const requested = handoff.switches.length;
      const withSwitches = (result: WorkshopPreviewMigrationSwitchResult) => ({
        ...outcome, switches: { requested, matched: switches.length, result },
      });
      if (switches.length === 0) return withSwitches('unmatched');
      if (dependencyConflict) return withSwitches('held');
      if (settled === null) return withSwitches('not-applied');
      const { undoDepth } = this.#snapshot.state;
      const applied = yield* awaitPort(this.#runAction('migrate_switches', session =>
        session.applyDirectSwitch({ kind: 'migrate-switches', switches })));
      return withSwitches(applied !== true ? 'not-applied'
        : this.#snapshot.state.undoDepth === undoDepth ? 'unchanged' : 'staged');
    });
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
      yield* this.#requireActionCurrent(generation, session);
      const before = session.getSnapshot();
      yield* awaitPort(session.repair());
      yield* this.#requireActionCurrent(generation, session);
      const after = session.getSnapshot();
      return after.undoDepth === before.undoDepth ? 'unchanged' as const : 'applied' as const;
    }).pipe(
      // The handler reports the failure it shows.
      failWithRecordedDefects,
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
  artifactAuthorization: WorkshopPreviewArtifactAuthorizationPort;
  reportingAvailable: boolean;
  lifecycleTarget?: WorkshopPreviewLifecycleTarget | null;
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
    artifactAuthorization,
    lifecycleTarget === undefined
      ? (
          typeof window === 'undefined'
            ? null
            : window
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

  const [dock] = useState<WorkshopPreviewDockMemory>(() => ({ last: null }));

  useEffect(() => store.connect(), [store]);

  const captured = snapshot.tavern.snapshotAvailable ? snapshot.state.card?.injection?.live ?? null : null;
  useEffect(() => {
    publishCapturedDirectoryInjection(captured);
    return () => publishCapturedDirectoryInjection(null);
  }, [captured]);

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
        <WorkshopPreviewClientContext.Provider value={client}>
          <WorkshopPreviewContext.Provider value={value}>
            <WorkshopPreviewDockContext.Provider value={dock}>
              {children}
            </WorkshopPreviewDockContext.Provider>
          </WorkshopPreviewContext.Provider>
        </WorkshopPreviewClientContext.Provider>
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

/** Null outside a Preview session, where the dock keeps only its own state. */
export function useWorkshopPreviewDockMemory(): WorkshopPreviewDockMemory | null {
  return useContext(WorkshopPreviewDockContext);
}

/** Null outside a Preview session, where no migration can be consumed. */
export function useWorkshopPreviewMigration(): WorkshopPreviewMigration | null {
  return useContext(WorkshopPreviewMigrationContext);
}

type WorkshopPreviewPackageCommand = Readonly<{
  state: WorkshopPreviewPackageIntentCommandState;
  execute(intent: WorkshopPreviewPackageIntent): Promise<LocalPreviewActionResult>;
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
  return useMemo(() => Object.freeze({
    selection: snapshot.selection,
    command: Object.freeze({
      state: snapshot.command,
      execute,
    }),
  }), [execute, snapshot]);
}
