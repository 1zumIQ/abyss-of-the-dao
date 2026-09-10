'use client';

import {
  isWorkshopTavernApplyPhaseDismissible,
  type WorkshopTavernArtifactTransferV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import {
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import type { BrowserAuthFacade } from '@daoyuan/auth/browser';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import type {
  WorkshopArtifactCapabilityFetch,
  WorkshopPrivateArtifactClient,
} from '@/modules/local-preview/client/private-artifact-fetch';
import type {
  WorkshopTavernApplyStateV1,
  WorkshopTavernApplyResultV1,
  WorkshopTavernBridgeClient,
  WorkshopTavernBridgeState,
  WorkshopTavernCapturedSnapshotV1,
  WorkshopTavernPreparedApplyV1,
} from '@/modules/local-preview/client/tavern-bridge';
import {
  presentWorkshopTavernActionError,
  shouldReportWorkshopTavernActionError,
  type WorkshopTavernAction,
} from '@/modules/local-preview/client/tavern-action-error';
import {
  reportWorkshopTavernClientFailure,
  type WorkshopTavernClientFailureOperation,
} from '@/modules/local-preview/client/tavern-console-diagnostics';
import type {
  WorkshopPreviewCardFile,
  WorkshopPreviewRegistrySnapshotSourceV1,
  WorkshopPreviewSession,
} from '@/modules/local-preview/client/workshop-preview-session';
import {
  WorkshopPreviewActionSupersededError,
  WorkshopPreviewBootstrapError,
  WorkshopPreviewSessionTerminatedError,
  WorkshopPreviewWorkerProtocolError,
  WorkshopTavernBridgeActionError,
  WorkshopTavernBridgeTransportError,
  WorkshopTavernSessionTerminatedError,
} from '@/modules/local-preview/client/workshop-preview-errors';
import type {
  WorkshopPreviewWorkerViewState,
} from '@/modules/local-preview/worker/protocol';
import {
  createEmptyLocalPreviewProjectionV1,
} from '@/modules/local-preview/ui/view-model/empty-projection';
import {
  useWorkshopConsumerRegistry,
} from '@/modules/registry/ui/client/session/WorkshopConsumerRegistryContext';
import {
  useWorkshopBrowserAuth,
} from '@/modules/shell/ui/useWorkshopBrowserAuth';
import { reportWorkshopClientFailure } from '@/platform/observability/client';
import type { WorkshopFailureDetailsData } from '@/platform/observability/support';
import {
  loadBrowserWorkshopPreviewSession,
} from './load-workshop-preview-session';
import {
  createWorkshopPreviewPackageSelection,
  emptyWorkshopPreviewPackageSelection,
  equalWorkshopPreviewPackageSelection,
  type WorkshopPreviewPackageSelection,
} from './package-selection';
import {
  classifyWorkshopPreviewFailure,
  WORKSHOP_PREVIEW_UI_ERRORS as UI_ERRORS,
  type WorkshopPreviewFailureUi,
  type WorkshopPreviewUiError,
} from './workshop-preview-failure-policy';

export type {
  WorkshopPreviewUiError,
  WorkshopPreviewUiErrorCode,
} from './workshop-preview-failure-policy';
export { isWorkshopTavernApplyPhaseDismissible };

/** 「尝试自动处理」的可见结果:是否真正改变了预览。 */
export type WorkshopPreviewRepairOutcome = 'applied' | 'unchanged' | 'failed';

export type WorkshopPreviewPackageIntent = Parameters<
  WorkshopPreviewSession['setPackageIntent']
>[1];

type WorkshopPreviewPackageIntentCommandState = Readonly<{
  lastIntent: WorkshopPreviewPackageIntent | null;
  status: 'idle' | 'pending' | 'failed';
  /** Successful commands reset package-local controls such as the pin picker. */
  successToken: number;
}>;

export type WorkshopPreviewReleaseSelections = Parameters<
  WorkshopPreviewSession['hydrateReleaseDocuments']
>[0];

export type WorkshopPreviewDirectSwitchAction = Parameters<
  WorkshopPreviewSession['applyDirectSwitch']
>[0];

export type WorkshopPreviewSelectComponent = Parameters<
  WorkshopPreviewSession['selectComponent']
>[0];

export type WorkshopPreviewPackageContentAction = Parameters<
  WorkshopPreviewSession['applyPackageContent']
>[2];

export type WorkshopPreviewActions = Readonly<{
  activateTavernBridge(): Promise<void>;
  start(): Promise<boolean>;
  importCardFile(file: WorkshopPreviewCardFile): Promise<boolean>;
  captureTavernSnapshot(): Promise<boolean>;
  setPackageIntent(
    packageId: string,
    intent: WorkshopPreviewPackageIntent,
  ): Promise<boolean>;
  selectComponent(componentId: WorkshopPreviewSelectComponent): Promise<boolean>;
  repair(): Promise<WorkshopPreviewRepairOutcome>;
  undo(): Promise<boolean>;
  resetChanges(): Promise<boolean>;
  hydrateReleaseDocuments(
    selections: WorkshopPreviewReleaseSelections,
  ): Promise<boolean>;
  applyDirectSwitch(action: WorkshopPreviewDirectSwitchAction): Promise<boolean>;
  applyPackageContent(
    packageId: string,
    version: string,
    operation: WorkshopPreviewPackageContentAction,
  ): Promise<boolean>;
  prepareTavernApply(): Promise<WorkshopTavernPreparedApplyV1 | null>;
  applyTavernPrepared(previewId: string): Promise<boolean>;
  cancelTavernPrepared(): Promise<void>;
}>;

export type WorkshopPreviewTavernOperation =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'capturing' }>
  | Readonly<{ status: 'preparing' }>
  | Readonly<{
      status: 'prepared';
      preview: WorkshopTavernPreparedApplyV1;
    }>
  | Readonly<{
      status: 'applying';
      preview: WorkshopTavernPreparedApplyV1;
      state: WorkshopTavernApplyStateV1 | null;
    }>
  | Readonly<{
      /** All Tavern operation failures, including local validation and readback. */
      status: 'failed';
      action: WorkshopTavernAction;
      message: string;
      diagnostic?: WorkshopFailureDetailsData;
    }>;

export type WorkshopPreviewTavernState = Readonly<{
  bridge: WorkshopTavernBridgeState;
  operation: WorkshopPreviewTavernOperation;
  snapshotAvailable: boolean;
}>;

type TavernFailureOperation = Extract<
  WorkshopTavernClientFailureOperation,
  `tavern_${string}`
>;

const TAVERN_APPLY_PREPARATION_DEADLINE_MS = 120_000;

function tavernPreparationAbortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new WorkshopPreviewActionSupersededError();
}

function settleBeforeTavernPreparationAbort<T>(
  operation: PromiseLike<T>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(tavernPreparationAbortReason(signal));
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (
      settle: (value: T | PromiseLike<T>) => void,
      value: T | PromiseLike<T>,
    ) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      settle(value);
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      reject(error instanceof Error
        ? error
        : new Error('Workshop Tavern preparation failed', { cause: error }));
    };
    const onAbort = () => fail(tavernPreparationAbortReason(signal));
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(operation).then(
      (value) => finish(resolve, value),
      fail,
    );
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
};

export type WorkshopLocalPreviewDetailsClient = Readonly<{
  loadNode: WorkshopPreviewSession['loadLocalPreviewNodeDetail'];
  loadEntryContent: WorkshopPreviewSession['loadLocalPreviewEntryContentDetail'];
}>;

export type WorkshopPreviewContextValue = Readonly<{
  state: WorkshopPreviewWorkerViewState;
  revision: number;
  registry: WorkshopPreviewRegistryAvailability;
  actionError: WorkshopPreviewUiError | null;
  tavern: WorkshopPreviewTavernState;
  actions: WorkshopPreviewActions;
  localDetails: WorkshopLocalPreviewDetailsClient;
}>;

export type WorkshopPreviewRegistryAvailability =
  | Readonly<{
      status: 'idle';
      source: null;
      error: null;
    }>
  | Readonly<{
      status: 'available';
      source: WorkshopPreviewRegistrySnapshotSourceV1;
      error: null;
    }>
  | Readonly<{
      status: 'unavailable';
      source: null;
      error: WorkshopPreviewUiError;
    }>;

export type WorkshopPreviewClient = Readonly<{
  actions: WorkshopPreviewActions;
  localDetails: WorkshopLocalPreviewDetailsClient;
}>;

type WorkshopPreviewSessionPort = Readonly<{
  getSnapshot(): WorkshopPreviewWorkerViewState;
  getRevision(): number;
  getRegistrySnapshotSource(): WorkshopPreviewRegistrySnapshotSourceV1 | null;
  subscribe(listener: () => void): () => void;
  connect(): () => void;
  dispose(): void;
  start(): Promise<WorkshopPreviewWorkerViewState>;
  importCardFile(
    file: WorkshopPreviewCardFile,
  ): Promise<WorkshopPreviewWorkerViewState>;
  importCardBytes(
    bytes: Uint8Array,
  ): Promise<WorkshopPreviewWorkerViewState>;
  importTavernSnapshot(
    snapshot: WorkshopTavernCapturedSnapshotV1,
  ): Promise<WorkshopPreviewWorkerViewState>;
  setPackageIntent(
    packageId: string,
    intent: WorkshopPreviewPackageIntent,
  ): Promise<WorkshopPreviewWorkerViewState>;
  selectComponent(
    componentId: WorkshopPreviewSelectComponent,
  ): Promise<WorkshopPreviewWorkerViewState>;
  repair(): Promise<WorkshopPreviewWorkerViewState>;
  undo(): Promise<WorkshopPreviewWorkerViewState>;
  resetChanges(): Promise<WorkshopPreviewWorkerViewState>;
  hydrateReleaseDocuments(
    selections: WorkshopPreviewReleaseSelections,
  ): Promise<WorkshopPreviewWorkerViewState>;
  applyDirectSwitch(
    action: WorkshopPreviewDirectSwitchAction,
  ): Promise<WorkshopPreviewWorkerViewState>;
  applyPackageContent(
    packageId: string,
    version: string,
    operation: WorkshopPreviewPackageContentAction,
  ): Promise<WorkshopPreviewWorkerViewState>;
  createTavernApplyPlan: WorkshopPreviewSession['createTavernApplyPlan'];
  loadLocalPreviewNodeDetail: WorkshopLocalPreviewDetailsClient['loadNode'];
  loadLocalPreviewEntryContentDetail:
    WorkshopLocalPreviewDetailsClient['loadEntryContent'];
}>;

export type WorkshopPreviewSessionFactory =
  () => WorkshopPreviewSessionPort | Promise<WorkshopPreviewSessionPort>;

export type WorkshopPreviewArtifactAuthorizationPort = Readonly<{
  require(): Promise<boolean>;
  fetchCapability: WorkshopArtifactCapabilityFetch;
}>;

export type WorkshopPreviewPageLifecycleTarget = Readonly<{
  addEventListener(
    type: 'pagehide',
    listener: (event: PageTransitionEvent) => void,
  ): void;
  removeEventListener(
    type: 'pagehide',
    listener: (event: PageTransitionEvent) => void,
  ): void;
}>;

export function createWorkshopPreviewArtifactAuthorizationPort(input: Readonly<{
  facade: Pick<BrowserAuthFacade, 'fetchConsumer'>;
  requestConsumerAuthorization(
    consumerPolicyId: ConsumerPolicyId,
  ): Promise<boolean>;
}>): WorkshopPreviewArtifactAuthorizationPort {
  return Object.freeze({
    fetchCapability: (resource, init) => input.facade.fetchConsumer(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      resource,
      init,
    ),
    require: () => input.requestConsumerAuthorization(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    ),
  });
}

const INITIAL_PREVIEW_STATE: WorkshopPreviewWorkerViewState = {
  analysis: {
    status: 'no-verdict',
    verdict: null,
    reason: 'initializing',
  },
  readOnly: false,
  card: null,
  undoDepth: 0,
  packageIntentDirection: null,
  projection: createEmptyLocalPreviewProjectionV1(),
};
Object.freeze(INITIAL_PREVIEW_STATE.analysis);
Object.freeze(INITIAL_PREVIEW_STATE.projection);
Object.freeze(INITIAL_PREVIEW_STATE);

type WorkshopPreviewReactSnapshot = Readonly<{
  state: WorkshopPreviewWorkerViewState;
  revision: number;
  registry: WorkshopPreviewRegistryAvailability;
  actionError: WorkshopPreviewUiError | null;
  tavern: WorkshopPreviewTavernState;
}>;

type WorkshopPreviewPackageStoreSnapshot = Readonly<{
  selection: WorkshopPreviewPackageSelection;
  command: WorkshopPreviewPackageIntentCommandState;
}>;

type ActivePackageIntentCommand = Readonly<{
  packageId: string;
}>;

type WorkshopTavernStoredPreparation = Readonly<{
  preview: WorkshopTavernPreparedApplyV1;
  baselineEpoch: number;
  sessionRevision: number;
  bridgeReleaseId: string;
  bridgeGeneration: number;
  bridge: WorkshopTavernBridgeClient;
}>;

const IDLE_REGISTRY_AVAILABILITY: WorkshopPreviewRegistryAvailability =
  Object.freeze({
    status: 'idle',
    source: null,
    error: null,
  });

const UNAVAILABLE_TAVERN_BRIDGE_STATE: WorkshopTavernBridgeState =
  Object.freeze({ status: 'unavailable' });
const IDLE_TAVERN_OPERATION: WorkshopPreviewTavernOperation =
  Object.freeze({ status: 'idle' });
const INITIAL_TAVERN_STATE: WorkshopPreviewTavernState = Object.freeze({
  bridge: UNAVAILABLE_TAVERN_BRIDGE_STATE,
  operation: IDLE_TAVERN_OPERATION,
  snapshotAvailable: false,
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

class WorkshopPreviewReactStore {
  readonly #createSession: WorkshopPreviewSessionFactory;
  readonly #artifactAuthorization:
    WorkshopPreviewArtifactAuthorizationPort | null;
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
  #tavernActionGeneration = 0;
  #documentActive = true;
  #mounted = false;
  #pageActive = false;
  #mountGeneration = 0;
  #session: WorkshopPreviewSessionPort | null = null;
  #sessionPromise: Promise<WorkshopPreviewSessionPort> | null = null;
  #disconnectSession: (() => void) | null = null;
  #unsubscribeSession: (() => void) | null = null;
  #snapshot = INITIAL_REACT_SNAPSHOT;
  #packageSelections = new Map<string, WorkshopPreviewPackageSelection>();
  #unsupportedCard = false;
  #tavernSnapshotId: string | null = null;
  #tavernBaselineEpoch = 0;
  #tavernPrepared: WorkshopTavernStoredPreparation | null = null;
  #activeTavernBridge: WorkshopTavernBridgeClient | null = null;
  #tavernBridgePromise: Promise<WorkshopTavernBridgeClient> | null = null;
  #tavernBridgeClient: WorkshopTavernBridgeClient | null = null;
  #disconnectTavernBridge: (() => void) | null = null;
  #unsubscribeTavernBridge: (() => void) | null = null;
  #artifactAbortController: AbortController | null = null;
  #artifactClient: WorkshopPrivateArtifactClient | null = null;
  readonly actions: WorkshopPreviewActions;
  readonly localDetails: WorkshopLocalPreviewDetailsClient;

  constructor(
    createSession: WorkshopPreviewSessionFactory,
    artifactAuthorization: WorkshopPreviewArtifactAuthorizationPort | null,
    lifecycleTarget: WorkshopPreviewPageLifecycleTarget | null,
  ) {
    this.#createSession = createSession;
    this.#artifactAuthorization = artifactAuthorization;
    this.#lifecycleTarget = lifecycleTarget;
    this.actions = Object.freeze({
      activateTavernBridge: () => this.#activateTavernBridge(),
      start: () => this.#runAction('start', (session) => session.start()),
      importCardFile: (file) => {
        this.#setTavernSnapshotId(null);
        return this.#runAction(
          'import_card',
          (session) => session.importCardFile(file),
        );
      },
      captureTavernSnapshot: () => this.#captureTavernSnapshot(),
      setPackageIntent: (packageId, intent) => this.#runAction(
        'set_package_intent',
        (session) => session.setPackageIntent(packageId, intent),
      ),
      selectComponent: (componentId) => this.#runAction(
        'select_component',
        (session) => session.selectComponent(componentId),
      ),
      repair: () => this.#runRepairAction(),
      undo: () => this.#runAction('undo', (session) => session.undo()),
      resetChanges: () => this.#runAction(
        'reset_changes',
        (session) => session.resetChanges(),
      ),
      hydrateReleaseDocuments: (selections) => this.#runAction(
        'hydrate_release_documents',
        (session) => session.hydrateReleaseDocuments(selections),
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
      prepareTavernApply: () => this.#prepareTavernApply(),
      applyTavernPrepared: (previewId) => this.#applyTavernPrepared(previewId),
      cancelTavernPrepared: () => this.#cancelTavernPrepared(),
    });
    this.localDetails = Object.freeze({
      loadNode: async (input, options) => (
        (await this.#getSession()).loadLocalPreviewNodeDetail(input, options)
      ),
      loadEntryContent: async (input, options) => (
        (await this.#getSession()).loadLocalPreviewEntryContentDetail(
          input,
          options,
        )
      ),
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
    this.#tavernActionGeneration += 1;
    this.#scrubTavernStateInBackground({
      clearSnapshot: true,
      cancelPrepared: true,
    });
    this.#releaseTavernBridge();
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
      this.#tavernActionGeneration += 1;
      this.#scrubTavernStateInBackground({
        clearSnapshot: true,
        cancelPrepared: true,
      });
      this.#releaseTavernBridge();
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

  async #activateTavernBridge(
    operation?: WorkshopTavernAction,
  ): Promise<void> {
    try {
      const bridge = await this.#getActivatedTavernBridge();
      if (!this.#mounted || !this.#pageActive) return;
      if (
        this.#tavernBridgeClient === bridge
        && this.#disconnectTavernBridge !== null
      ) return;

      this.#releaseTavernBridge();
      this.#tavernBridgeClient = bridge;
      try {
        this.#unsubscribeTavernBridge = bridge.subscribe(() => {
          if (this.#tavernBridgeClient !== bridge) return;
          this.#setTavernBridgeState(bridge.getSnapshot());
        });
        this.#disconnectTavernBridge = bridge.connect();
        this.#setTavernBridgeState(bridge.getSnapshot());
      } catch (error) {
        this.#releaseTavernBridge();
        throw error;
      }
    } catch (error) {
      if (
        operation !== undefined
        && !(error instanceof WorkshopTavernBridgeTransportError)
        && !(error instanceof WorkshopTavernBridgeActionError)
        && !(error instanceof WorkshopTavernSessionTerminatedError)
      ) {
        throw new WorkshopTavernBridgeTransportError(
          operation,
          'unavailable',
          error,
        );
      }
      throw error;
    }
  }

  #releaseTavernBridge(): void {
    this.#unsubscribeTavernBridge?.();
    this.#unsubscribeTavernBridge = null;
    this.#disconnectTavernBridge?.();
    this.#disconnectTavernBridge = null;
    this.#tavernBridgeClient = null;
    this.#setTavernBridgeState(UNAVAILABLE_TAVERN_BRIDGE_STATE);
  }

  async #getActivatedTavernBridge(): Promise<WorkshopTavernBridgeClient> {
    if (this.#tavernBridgePromise) return this.#tavernBridgePromise;

    const bridgePromise = import(
      '@/modules/local-preview/client/tavern-bridge'
    ).then((tavernBridge) => {
      if (this.#documentActive) {
        tavernBridge.activateBrowserWorkshopTavernBridgeForDocument();
      }
      return tavernBridge.getBrowserWorkshopTavernBridgeClient();
    });
    this.#tavernBridgePromise = bridgePromise;
    try {
      return await bridgePromise;
    } catch (error) {
      if (this.#tavernBridgePromise === bridgePromise) {
        this.#tavernBridgePromise = null;
      }
      throw error;
    }
  }

  #getSession(): Promise<WorkshopPreviewSessionPort> {
    if (this.#session) return Promise.resolve(this.#session);
    if (this.#sessionPromise) return this.#sessionPromise;

    const sessionPromise = Promise.resolve()
      .then(async () => {
        try {
          return await this.#createSession();
        } catch (error) {
          if (error instanceof WorkshopPreviewBootstrapError) throw error;
          throw new WorkshopPreviewBootstrapError('session-create', {
            cause: error,
          });
        }
      })
      .then((session) => {
        if (
          !this.#mounted
          || !this.#pageActive
          || this.#sessionPromise !== sessionPromise
        ) {
          session.dispose();
          throw new WorkshopPreviewSessionTerminatedError();
        }
        try {
          this.#session = session;
          this.#unsubscribeSession = session.subscribe(() => {
            const { changed, changedPackageIds } = this.#syncSnapshot();
            if (!this.#isSessionWritable(session)) {
              this.#invalidateTerminalSession();
            }
            this.#notifyPackages(changedPackageIds);
            if (changed) this.#notify();
          });
          this.#disconnectSession = session.connect();
          this.#sessionPromise = null;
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
      });
    this.#sessionPromise = sessionPromise;
    void sessionPromise.catch(() => {
      if (this.#sessionPromise === sessionPromise) {
        this.#sessionPromise = null;
      }
    });
    return sessionPromise;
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
    this.#snapshot = Object.freeze({
      state,
      revision,
      registry,
      actionError: this.#snapshot.actionError,
      tavern: this.#snapshot.tavern,
    });
    return { changed: true, changedPackageIds };
  }

  #indexPackageSelections(
    state: WorkshopPreviewWorkerViewState,
  ): readonly string[] {
    const projectedByPackageId = new Map(
      state.projection.packages.map((selection) => (
        [selection.packageId, selection] as const
      )),
    );
    const unsupportedCard = state.card?.status === 'unsupported-card';
    const packageIds = new Set([
      ...this.#packageSelections.keys(),
      ...projectedByPackageId.keys(),
    ]);
    if (unsupportedCard !== this.#unsupportedCard) {
      for (const packageId of this.#packageListeners.keys()) {
        packageIds.add(packageId);
      }
    }

    const nextSelections = new Map<string, WorkshopPreviewPackageSelection>();
    const changedPackageIds: string[] = [];
    for (const packageId of packageIds) {
      const projected = projectedByPackageId.get(packageId);
      const previous = this.#getPackageSelection(packageId);
      const next = projected
        ? createWorkshopPreviewPackageSelection(projected, unsupportedCard)
        : emptyWorkshopPreviewPackageSelection(unsupportedCard);
      const stable = equalWorkshopPreviewPackageSelection(previous, next)
        ? previous
        : next;
      if (stable !== previous) changedPackageIds.push(packageId);
      if (projected !== undefined) {
        nextSelections.set(packageId, stable);
      }
    }
    this.#packageSelections = nextSelections;
    this.#unsupportedCard = unsupportedCard;
    for (const packageId of changedPackageIds) {
      this.#packageSnapshots.delete(packageId);
    }
    return changedPackageIds;
  }

  #isSessionWritable(session: WorkshopPreviewSessionPort): boolean {
    const state = session.getSnapshot();
    return !state.readOnly
      && state.analysis.reason !== 'snapshot-expired'
      && state.analysis.reason !== 'ended-reload-required';
  }

  #invalidateTerminalSession(): void {
    this.#actionGeneration += 1;
    this.#tavernActionGeneration += 1;
    this.#scrubTavernStateInBackground({
      clearSnapshot: true,
      cancelPrepared: true,
    });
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

  #setTavernBridgeState(bridge: WorkshopTavernBridgeState): void {
    if (this.#snapshot.tavern.bridge === bridge) return;
    this.#snapshot = Object.freeze({
      ...this.#snapshot,
      tavern: Object.freeze({
        ...this.#snapshot.tavern,
        bridge,
      }),
    });
    this.#notify();

    const prepared = this.#tavernPrepared;
    if (!prepared || this.#snapshot.tavern.operation.status === 'applying') {
      return;
    }
    if (
      bridge.status === 'ready'
      && bridge.releaseId === prepared.bridgeReleaseId
      && bridge.generation === prepared.bridgeGeneration
    ) return;
    this.#tavernActionGeneration += 1;
    this.#scrubTavernStateInBackground({
      clearSnapshot: false,
      cancelPrepared: true,
    });
  }

  #setTavernOperation(operation: WorkshopPreviewTavernOperation): void {
    if (this.#snapshot.tavern.operation === operation) return;
    this.#snapshot = Object.freeze({
      ...this.#snapshot,
      tavern: Object.freeze({
        ...this.#snapshot.tavern,
        operation,
      }),
    });
    this.#notify();
  }

  #setTavernSnapshotId(snapshotId: string | null): void {
    const available = snapshotId !== null;
    if (
      this.#tavernSnapshotId === snapshotId
      && this.#snapshot.tavern.snapshotAvailable === available
    ) return;
    this.#tavernBaselineEpoch += 1;
    this.#tavernSnapshotId = snapshotId;
    this.#snapshot = Object.freeze({
      ...this.#snapshot,
      tavern: Object.freeze({
        ...this.#snapshot.tavern,
        snapshotAvailable: available,
      }),
    });
    this.#notify();
  }

  #invalidatePreparedTavernBaseline(
    prepared: WorkshopTavernStoredPreparation,
  ): boolean {
    if (
      this.#tavernBaselineEpoch !== prepared.baselineEpoch
      || this.#tavernSnapshotId !== prepared.preview.snapshotId
    ) return false;
    this.#setTavernSnapshotId(null);
    return true;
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

  #reportFailure(
    error: unknown,
    operation: string,
  ): WorkshopPreviewFailureUi | null {
    const disposition = classifyWorkshopPreviewFailure(error);
    let failureId: string | null = null;
    if (disposition.report !== null) {
      failureId = reportWorkshopClientFailure(error, {
        ...(disposition.ui?.error.failureId ? { failureId: disposition.ui.error.failureId } : {}),
        subsystem: disposition.ui?.target === 'registry'
          ? 'registry'
          : 'session',
        operation: `local_preview_${operation}`,
        retryable: disposition.ui?.error.retryable,
        errorProjection: disposition.report.projection,
      }, {
        capture: disposition.report.error,
      });
    }
    const failure = disposition.ui === null ? null : {
      ...disposition.ui,
      error: {
        ...disposition.ui.error,
        ...(disposition.ui.error.failureId || !failureId
          ? {}
          : { failureId }),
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

  #handleTavernActionFailure(
    error: unknown,
    action: WorkshopTavernAction,
    operation: string,
    tavernGeneration: number,
  ): void {
    const isTavernFailure = error instanceof WorkshopTavernBridgeActionError
      || error instanceof WorkshopTavernBridgeTransportError
      || error instanceof WorkshopTavernSessionTerminatedError;
    let message: string | null;
    let diagnostic: WorkshopFailureDetailsData | undefined;
    if (isTavernFailure) {
      let failureId: string | null = null;
      if (shouldReportWorkshopTavernActionError(error)) {
        failureId = reportWorkshopTavernClientFailure(
          error,
          TAVERN_FAILURE_OPERATIONS[action],
        );
      }
      message = presentWorkshopTavernActionError(action, error);
      diagnostic = {
        failureId,
        actionId: error instanceof WorkshopTavernBridgeActionError ? error.actionId : null,
        code: error instanceof WorkshopTavernBridgeActionError ? error.controllerCode : error.code,
        operation: TAVERN_FAILURE_OPERATIONS[action],
        stage: error instanceof WorkshopTavernBridgeActionError ? error.diagnostic?.stage : null,
      };
    } else {
      const failure = this.#reportFailure(error, operation)?.error;
      message = failure?.message ?? null;
      if (failure) diagnostic = { failureId: failure.failureId, code: failure.code, stage: failure.stage, operation };
    }
    if (
      this.#mounted
      && this.#pageActive
      && this.#tavernActionGeneration === tavernGeneration
    ) {
      if (message !== null) {
        this.#setTavernFailure(action, message, diagnostic);
      } else {
        this.#setTavernOperation(IDLE_TAVERN_OPERATION);
      }
    }
  }

  #setTavernFailure(action: WorkshopTavernAction, message: string, diagnostic?: WorkshopFailureDetailsData): void {
    this.#setTavernOperation(Object.freeze({ status: 'failed', action, message, ...(diagnostic ? { diagnostic } : {}) }));
  }

  #beginAction(): number {
    this.#cancelActivePackageCommand();
    this.#invalidateCancellableTavernOperationForPreviewAction();
    const generation = ++this.#actionGeneration;
    if (this.#mounted && this.#pageActive) this.#setActionError(null);
    return generation;
  }

  async #runStartedAction(
    operationName: string,
    operation: (
      session: WorkshopPreviewSessionPort,
    ) => Promise<WorkshopPreviewWorkerViewState>,
    generation: number,
  ): Promise<boolean> {
    try {
      const session = await this.#getSession();
      this.#assertActionCurrent(generation, session);
      await operation(session);
      this.#assertActionCurrent(generation, session);
      return true;
    } catch (actionError) {
      this.#handleFailure(actionError, operationName, generation);
      return false;
    }
  }

  #runAction(
    operationName: string,
    operation: (
      session: WorkshopPreviewSessionPort,
    ) => Promise<WorkshopPreviewWorkerViewState>,
  ): Promise<boolean> {
    return this.#runStartedAction(
      operationName,
      operation,
      this.#beginAction(),
    );
  }

  async #runPackageIntentCommand(
    packageId: string,
    intent: WorkshopPreviewPackageIntent,
  ): Promise<boolean> {
    const current = this.#getPackageCommandState(packageId);
    if (current.status === 'pending') return false;

    const actionGeneration = this.#beginAction();
    const active = Object.freeze({ packageId });
    this.#activePackageCommand = active;
    this.#setPackageCommandState(packageId, {
      lastIntent: intent,
      status: 'pending',
      successToken: current.successToken,
    });

    const succeeded = await this.#runStartedAction(
      'set_package_intent',
      (session) => session.setPackageIntent(packageId, intent),
      actionGeneration,
    );
    if (
      this.#activePackageCommand !== active
      || !this.#mounted
      || !this.#pageActive
      || this.#actionGeneration !== actionGeneration
    ) {
      return false;
    }

    this.#activePackageCommand = null;
    const latest = this.#getPackageCommandState(packageId);
    this.#setPackageCommandState(packageId, {
      lastIntent: intent,
      status: succeeded ? 'idle' : 'failed',
      successToken: succeeded
        ? latest.successToken + 1
        : latest.successToken,
    });
    return succeeded;
  }

  #cancelActivePackageCommand(): void {
    const active = this.#activePackageCommand;
    if (!active) return;
    this.#activePackageCommand = null;
    const current = this.#getPackageCommandState(active.packageId);
    if (current.status !== 'pending') return;
    this.#setPackageCommandState(active.packageId, {
      ...current,
      status: 'idle',
    });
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
   * The undo-depth delta between before and after an auto-resolve is the
   * visible-change signal: the Worker skips the undo frame for no-op commits
   * (visible state unchanged), so an unchanged depth means nothing was
   * adjustable this run.
   */
  async #runRepairAction(): Promise<WorkshopPreviewRepairOutcome> {
    const generation = this.#beginAction();
    try {
      const session = await this.#getSession();
      this.#assertActionCurrent(generation, session);
      const before = session.getSnapshot();
      await session.repair();
      this.#assertActionCurrent(generation, session);
      const after = session.getSnapshot();
      return after.undoDepth === before.undoDepth ? 'unchanged' : 'applied';
    } catch (actionError) {
      this.#handleFailure(actionError, 'repair', generation);
      return 'failed';
    }
  }

  async #captureTavernSnapshot(): Promise<boolean> {
    const currentOperation = this.#snapshot.tavern.operation;
    if (
      currentOperation.status === 'capturing'
      || currentOperation.status === 'preparing'
      || currentOperation.status === 'applying'
    ) return false;
    const cancellations = this.#scrubTavernState({
      // A reread starts a new baseline transaction. Keeping the previous
      // baseline available while that transaction is in flight would allow a
      // failed reread to expose an apply action for state the user explicitly
      // asked us to replace.
      clearSnapshot: true,
      cancelPrepared: true,
    });
    const tavernGeneration = ++this.#tavernActionGeneration;
    if (!this.#mounted || !this.#pageActive) return false;
    this.#setActionError(null);
    this.#setTavernOperation(Object.freeze({ status: 'capturing' }));

    try {
      const [session] = await Promise.all([
        this.#getSession(),
        this.#activateTavernBridge('capture'),
        this.#requireTavernCancellations(cancellations),
      ]);
      const bridge = this.#tavernBridgeClient;
      if (!bridge) throw new WorkshopPreviewActionSupersededError();
      const sessionRevision = session.getRevision();
      this.#assertTavernActionCurrent(
        tavernGeneration,
        session,
        sessionRevision,
      );
      const bridgeState = bridge.getSnapshot();
      if (bridgeState.status !== 'ready') {
        throw new WorkshopTavernBridgeTransportError(
          'capture',
          'unavailable',
        );
      }
      this.#assertTavernPreSendCurrent(
        tavernGeneration,
        session,
        sessionRevision,
        bridge,
        bridgeState,
      );
      const captured = await bridge.captureSnapshot();
      this.#assertTavernPreSendCurrent(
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
      await session.importTavernSnapshot(snapshot);
      this.#assertTavernPreSendCurrent(
        tavernGeneration,
        session,
        null,
        bridge,
        bridgeState,
      );
      this.#setTavernSnapshotId(snapshot.snapshotId);
      this.#setTavernOperation(IDLE_TAVERN_OPERATION);
      return true;
    } catch (error) {
      this.#handleTavernActionFailure(
        error,
        'capture',
        'capture_tavern_snapshot',
        tavernGeneration,
      );
      return false;
    }
  }

  async #prepareTavernApply():
    Promise<WorkshopTavernPreparedApplyV1 | null> {
    const currentOperation = this.#snapshot.tavern.operation;
    if (
      currentOperation.status === 'capturing'
      || currentOperation.status === 'preparing'
      || currentOperation.status === 'prepared'
      || currentOperation.status === 'applying'
    ) return null;
    const cancellations = this.#scrubTavernState({
      clearSnapshot: false,
      cancelPrepared: true,
    });
    const tavernGeneration = ++this.#tavernActionGeneration;
    const snapshotId = this.#tavernSnapshotId;
    if (!snapshotId) {
      this.#setTavernOperation(IDLE_TAVERN_OPERATION);
      if (this.#mounted && this.#pageActive) {
        this.#setTavernFailure('prepare', UI_ERRORS.checkIncomplete.message);
      }
      return null;
    }
    if (!this.#mounted || !this.#pageActive) return null;
    this.#setActionError(null);
    this.#setTavernOperation(Object.freeze({ status: 'preparing' }));
    const controller = new AbortController();
    this.#artifactAbortController = controller;
    const preparationDeadline = setTimeout(() => {
      controller.abort(new WorkshopTavernBridgeTransportError(
        'prepare',
        'timeout',
      ));
    }, TAVERN_APPLY_PREPARATION_DEADLINE_MS);
    const signal = controller.signal;
    let bridge: WorkshopTavernBridgeClient | null = null;
    try {
      const [
        session,
        ,
        { createWorkshopTavernApplyPreparation },
      ] = await settleBeforeTavernPreparationAbort(Promise.all([
        this.#getSession(),
        this.#activateTavernBridge('prepare'),
        import('@/modules/local-preview/client/tavern-apply-client'),
        this.#requireTavernCancellations(cancellations),
      ]), signal);
      const sessionRevision = session.getRevision();
      this.#assertTavernActionCurrent(
        tavernGeneration,
        session,
        sessionRevision,
      );
      bridge = this.#tavernBridgeClient;
      if (!bridge) throw new WorkshopPreviewActionSupersededError();
      this.#activeTavernBridge = bridge;
      const bridgeState = bridge.getSnapshot();
      if (bridgeState.status !== 'ready') {
        throw new WorkshopTavernBridgeTransportError(
          'prepare',
          'unavailable',
        );
      }
      this.#assertTavernPreSendCurrent(
        tavernGeneration,
        session,
        sessionRevision,
        bridge,
        bridgeState,
      );
      const draft = await settleBeforeTavernPreparationAbort(
        session.createTavernApplyPlan(snapshotId),
        signal,
      );
      this.#assertTavernPreSendCurrent(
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
          this.#setTavernOperation(IDLE_TAVERN_OPERATION);
          return null;
        }
        const authorized = await settleBeforeTavernPreparationAbort(
          artifactAuthorization.require(),
          signal,
        );
        this.#assertTavernPreSendCurrent(
          tavernGeneration,
          session,
          sessionRevision,
          bridge,
          bridgeState,
        );
        if (!authorized) {
          this.#setTavernOperation(IDLE_TAVERN_OPERATION);
          return null;
        }
        const { createWorkshopPrivateArtifactClient } =
          await settleBeforeTavernPreparationAbort(
            import('@/modules/local-preview/client/private-artifact-fetch'),
            signal,
          );
        this.#assertTavernPreSendCurrent(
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
          });
          this.#artifactClient = artifactClient;
        }
      }
      this.#assertTavernPreSendCurrent(
        tavernGeneration,
        session,
        sessionRevision,
        bridge,
        bridgeState,
      );
      const artifacts: WorkshopTavernArtifactTransferV1[] = [];
      for (const download of preparation.downloads) {
        if (!artifactClient) throw new WorkshopPreviewWorkerProtocolError();
        const artifact = await settleBeforeTavernPreparationAbort(
          artifactClient.download({ ...download, signal }),
          signal,
        );
        this.#assertTavernPreSendCurrent(
          tavernGeneration,
          session,
          sessionRevision,
          bridge,
          bridgeState,
        );
        artifacts.push(artifact);
      }
      const preview = await settleBeforeTavernPreparationAbort(
        bridge.prepareApply(
          preparation.plan,
          preparation.registrySnapshot,
          artifacts,
        ),
        signal,
      );
      this.#assertTavernPreSendCurrent(
        tavernGeneration,
        session,
        sessionRevision,
        bridge,
        bridgeState,
      );
      if (preview.snapshotId !== snapshotId) {
        throw new WorkshopPreviewWorkerProtocolError();
      }
      this.#tavernPrepared = Object.freeze({
        preview,
        baselineEpoch: this.#tavernBaselineEpoch,
        sessionRevision,
        bridgeReleaseId: bridgeState.releaseId,
        bridgeGeneration: bridgeState.generation,
        bridge,
      });
      this.#setTavernOperation(Object.freeze({
        status: 'prepared',
        preview,
      }));
      return preview;
    } catch (error) {
      if (bridge) {
        void bridge.cancelPrepared().catch(() => undefined);
      }
      this.#handleTavernActionFailure(
        error,
        'prepare',
        'prepare_tavern_apply',
        tavernGeneration,
      );
      return null;
    } finally {
      clearTimeout(preparationDeadline);
      if (this.#artifactAbortController === controller) {
        this.#artifactAbortController = null;
      }
      if (this.#activeTavernBridge === bridge) {
        this.#activeTavernBridge = null;
      }
    }
  }

  async #applyTavernPrepared(previewId: string): Promise<boolean> {
    const operation = this.#snapshot.tavern.operation;
    if (
      operation.status !== 'prepared'
      || operation.preview.previewId !== previewId
    ) return false;
    const tavernGeneration = ++this.#tavernActionGeneration;
    const prepared = this.#tavernPrepared;
    const session = this.#session;
    if (
      !prepared
      || !session
      || prepared.preview.previewId !== previewId
      || session.getRevision() !== prepared.sessionRevision
      || !this.#isSessionWritable(session)
      || !this.#mounted
      || !this.#pageActive
    ) {
      this.#scrubTavernStateInBackground({
        clearSnapshot: false,
        cancelPrepared: true,
      });
      if (this.#mounted && this.#pageActive) {
        this.#setTavernFailure('apply', UI_ERRORS.checkIncomplete.message);
      }
      return false;
    }
    this.#setActionError(null);
    const bridge = prepared.bridge;
    this.#activeTavernBridge = bridge;
    this.#setTavernOperation(Object.freeze({
      status: 'applying',
      preview: prepared.preview,
      state: null,
    }));
    try {
      const bridgeState = bridge.getSnapshot();
      let result: WorkshopTavernApplyResultV1;
      try {
        if (
          bridgeState.status !== 'ready'
          || bridgeState.releaseId !== prepared.bridgeReleaseId
          || bridgeState.generation !== prepared.bridgeGeneration
        ) {
          throw new WorkshopTavernBridgeTransportError(
            'apply',
            'unavailable',
          );
        }
        this.#assertTavernPreSendCurrent(
          tavernGeneration,
          session,
          prepared.sessionRevision,
          bridge,
          bridgeState,
          prepared,
        );
        result = await bridge.applyPrepared(
          previewId,
          (state) => {
            try {
              this.#assertTavernPreSendCurrent(
                tavernGeneration,
                session,
                prepared.sessionRevision,
                bridge,
                bridgeState,
                prepared,
              );
              this.#setTavernOperation(Object.freeze({
                status: 'applying',
                preview: prepared.preview,
                state,
              }));
            } catch {
              // A stale apply must not publish progress into a new UI lifetime.
            }
          },
        );
      } catch (error) {
        if (this.#tavernPrepared === prepared) {
          this.#tavernPrepared = null;
        }
        void bridge.cancelPrepared().catch(() => undefined);
        this.#invalidatePreparedTavernBaseline(prepared);
        this.#handleTavernActionFailure(
          error,
          'apply',
          'apply_tavern_prepared',
          tavernGeneration,
        );
        return false;
      }

      try {
        this.#assertTavernActionCurrent(
          tavernGeneration,
          session,
          prepared.sessionRevision,
          prepared,
        );
        if (result.sourceSnapshotId !== prepared.preview.snapshotId) {
          throw new WorkshopPreviewWorkerProtocolError();
        }
        await session.importTavernSnapshot(Object.freeze({
          snapshotId: result.snapshotId,
          snapshotBytes: result.snapshotBytes,
        }));
        this.#assertTavernActionCurrent(
          tavernGeneration,
          session,
          null,
          prepared,
        );
      } catch (error) {
        this.#handleAppliedTavernBaselineFailure(
          error,
          tavernGeneration,
          session,
          prepared,
        );
        return true;
      }
      this.#tavernPrepared = null;
      this.#setTavernSnapshotId(result.snapshotId);
      this.#setTavernOperation(IDLE_TAVERN_OPERATION);
      return true;
    } finally {
      if (this.#activeTavernBridge === bridge) {
        this.#activeTavernBridge = null;
      }
    }
  }

  #handleAppliedTavernBaselineFailure(
    error: unknown,
    tavernGeneration: number,
    session: WorkshopPreviewSessionPort,
    prepared: WorkshopTavernStoredPreparation,
  ): void {
    if (this.#tavernPrepared === prepared) this.#tavernPrepared = null;
    if (this.#tavernActionGeneration === tavernGeneration) {
      this.#setTavernOperation(IDLE_TAVERN_OPERATION);
    }
    const failure = this.#reportFailure(
      error,
      'refresh_applied_tavern_snapshot',
    );
    if (
      !this.#mounted
      || !this.#pageActive
      || this.#session !== session
    ) return;
    if (!this.#invalidatePreparedTavernBaseline(prepared)) return;
    this.#setTavernFailure('apply', UI_ERRORS.tavernBaselineRefreshRequired.message, {
      failureId: failure?.error.failureId,
      code: failure?.error.code,
      stage: failure?.error.stage,
      operation: 'refresh_applied_tavern_snapshot',
    });
  }

  async #cancelTavernPrepared(): Promise<void> {
    const operation = this.#snapshot.tavern.operation;
    const cancellable = operation.status === 'prepared'
      || (
        operation.status === 'applying'
        && (
          operation.state === null
          || isWorkshopTavernApplyPhaseDismissible(operation.state.state)
        )
      );
    if (!cancellable) return;
    const tavernGeneration = ++this.#tavernActionGeneration;
    const cancellations = this.#scrubTavernState({
      clearSnapshot: false,
      cancelPrepared: true,
    });
    try {
      await this.#requireTavernCancellations(cancellations);
    } catch (error) {
      this.#handleTavernActionFailure(
        error,
        'cancel',
        'cancel_tavern_prepared',
        tavernGeneration,
      );
    }
  }

  async #requireTavernCancellations(
    cancellations: readonly Promise<void>[],
  ): Promise<void> {
    const settled = await Promise.allSettled(cancellations);
    const failure = settled.find(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (failure) throw failure.reason;
  }

  #scrubTavernState(options: Readonly<{
    clearSnapshot: boolean;
    cancelPrepared: boolean;
  }>): readonly Promise<void>[] {
    this.#artifactAbortController?.abort(
      new WorkshopPreviewActionSupersededError(),
    );
    this.#artifactAbortController = null;
    const bridges = new Set<WorkshopTavernBridgeClient>();
    if (options.cancelPrepared) {
      if (this.#activeTavernBridge) bridges.add(this.#activeTavernBridge);
      if (this.#tavernPrepared) bridges.add(this.#tavernPrepared.bridge);
    }
    this.#activeTavernBridge = null;
    this.#tavernPrepared = null;
    this.#setTavernOperation(IDLE_TAVERN_OPERATION);
    if (options.clearSnapshot) this.#setTavernSnapshotId(null);
    return [...bridges].map((bridge) => bridge.cancelPrepared());
  }

  #scrubTavernStateInBackground(options: Readonly<{
    clearSnapshot: boolean;
    cancelPrepared: boolean;
  }>): void {
    void Promise.allSettled(this.#scrubTavernState(options));
  }

  #invalidateCancellableTavernOperationForPreviewAction(): void {
    if (this.#snapshot.tavern.operation.status === 'applying') return;
    this.#tavernActionGeneration += 1;
    this.#scrubTavernStateInBackground({
      clearSnapshot: false,
      cancelPrepared: true,
    });
  }

  #assertTavernActionCurrent(
    generation: number,
    session: WorkshopPreviewSessionPort,
    sessionRevision: number | null,
    expectedPrepared?: WorkshopTavernStoredPreparation,
  ): void {
    if (
      !this.#mounted
      || !this.#pageActive
      || this.#tavernActionGeneration !== generation
      || this.#session !== session
      || (sessionRevision !== null && session.getRevision() !== sessionRevision)
      || !this.#isSessionWritable(session)
      || (expectedPrepared && this.#tavernPrepared !== expectedPrepared)
    ) {
      throw new WorkshopPreviewActionSupersededError();
    }
  }

  #assertTavernPreSendCurrent(
    generation: number,
    session: WorkshopPreviewSessionPort,
    sessionRevision: number | null,
    bridge: WorkshopTavernBridgeClient,
    expectedBridge: Readonly<{
      status: 'ready';
      releaseId: string;
      generation: number;
    }>,
    expectedPrepared?: WorkshopTavernStoredPreparation,
  ): void {
    this.#assertTavernActionCurrent(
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

const WorkshopPreviewContext = createContext<WorkshopPreviewContextValue | null>(
  null,
);
const WorkshopPreviewClientContext =
  createContext<WorkshopPreviewClient | null>(null);
const WorkshopPreviewPackageStoreContext =
  createContext<WorkshopPreviewReactStore | null>(null);

type WorkshopPreviewSessionBoundaryProps = Readonly<{
  children: ReactNode;
  createSession: WorkshopPreviewSessionFactory;
  artifactAuthorization?: WorkshopPreviewArtifactAuthorizationPort;
  lifecycleTarget?: WorkshopPreviewPageLifecycleTarget | null;
}>;

/** Internal injection seam used to verify the real session lifecycle. */
export function WorkshopPreviewSessionBoundary({
  children,
  createSession,
  artifactAuthorization,
  lifecycleTarget,
}: WorkshopPreviewSessionBoundaryProps) {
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
  ));
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );

  useEffect(() => store.connect(), [store]);

  const value = useMemo<WorkshopPreviewContextValue>(() => Object.freeze({
    actions: store.actions,
    actionError: snapshot.actionError,
    tavern: snapshot.tavern,
    localDetails: store.localDetails,
    revision: snapshot.revision,
    registry: snapshot.registry,
    state: snapshot.state,
  }), [snapshot, store]);
  const client = useMemo<WorkshopPreviewClient>(() => Object.freeze({
    actions: store.actions,
    localDetails: store.localDetails,
  }), [store]);

  return (
    <WorkshopPreviewPackageStoreContext.Provider value={store}>
      <WorkshopPreviewClientContext.Provider value={client}>
        <WorkshopPreviewContext.Provider value={value}>
          {children}
        </WorkshopPreviewContext.Provider>
      </WorkshopPreviewClientContext.Provider>
    </WorkshopPreviewPackageStoreContext.Provider>
  );
}

export function WorkshopPreviewProvider({ children }: Readonly<{
  children: ReactNode;
}>) {
  const auth = useWorkshopBrowserAuth();
  const registry = useWorkshopConsumerRegistry();
  const artifactAuthorization = useMemo<
    WorkshopPreviewArtifactAuthorizationPort
  >(() => createWorkshopPreviewArtifactAuthorizationPort({
    facade: auth.facade,
    requestConsumerAuthorization: auth.requestConsumerAuthorization,
  }), [auth.facade, auth.requestConsumerAuthorization]);
  const createSession = useMemo<WorkshopPreviewSessionFactory>(() => (
    () => loadBrowserWorkshopPreviewSession({
      loadModule: () => import('./create-workshop-preview-session'),
      loadWorkerFactory: () => import(
        '#workshop/provider/preview-worker'
      ).then((provider) => provider.createWorkshopPreviewWorker),
      registryBytes: Object.freeze({
        loadForWorker: registry.copyPinnedBytesForPreview,
      }),
    })
  ), [registry.copyPinnedBytesForPreview]);

  return (
    <WorkshopPreviewSessionBoundary
      artifactAuthorization={artifactAuthorization}
      createSession={createSession}
    >
      {children}
    </WorkshopPreviewSessionBoundary>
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

type WorkshopPreviewPackageCommand = Readonly<{
  state: WorkshopPreviewPackageIntentCommandState;
  execute(intent: WorkshopPreviewPackageIntent): Promise<boolean>;
  retry(): Promise<boolean>;
}>;

type WorkshopPreviewPackage = Readonly<{
  selection: WorkshopPreviewPackageSelection;
  command: WorkshopPreviewPackageCommand;
}>;

export function useWorkshopPreviewPackage(
  packageId: string,
): WorkshopPreviewPackage {
  const store = useContext(WorkshopPreviewPackageStoreContext);
  if (!store) {
    throw new Error(
      'useWorkshopPreviewPackage must be used within WorkshopPreviewProvider',
    );
  }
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
