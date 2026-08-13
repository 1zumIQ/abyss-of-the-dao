'use client';

import {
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
  WorkshopTavernBridgeClient,
  WorkshopTavernPreparedApplyV1,
  WorkshopTavernCapturedSnapshotV1,
} from '@/modules/local-preview/client/tavern-bridge';
import type {
  WorkshopPreviewCardFile,
  WorkshopPreviewRegistrySnapshotSourceV1,
  WorkshopPreviewSession,
} from '@/modules/local-preview/client/workshop-preview-session';
import {
  WorkshopPreviewBootstrapError,
  WorkshopPreviewActionSupersededError,
  WorkshopPreviewSessionTerminatedError,
  WorkshopPreviewWorkerActionError,
  WorkshopPreviewWorkerProtocolError,
  type WorkshopPreviewBootstrapStage,
} from '@/modules/local-preview/client/workshop-preview-errors';
import type {
  WorkshopPreviewWorkerViewStateV4,
} from '@/modules/local-preview/worker/protocol';
import {
  createEmptyLocalPreviewProjectionV1,
} from '@/modules/local-preview/ui/view-model/empty-projection';
import {
  localPreviewAnalysisPresentationV1,
} from '@/modules/local-preview/ui/view-model';
import {
  useWorkshopConsumerRegistry,
} from '@/modules/registry/ui/client/session';
import {
  useWorkshopBrowserAuth,
} from '@/modules/shell/ui/useWorkshopBrowserAuth';
import {
  loadBrowserWorkshopPreviewSession,
} from './load-workshop-preview-session';

export type WorkshopPreviewUiErrorCode =
  | 'card-invalid'
  | 'registry-unavailable'
  | 'snapshot-expired'
  | 'session-ended'
  | 'apply-outcome-unknown'
  | 'check-incomplete';

export type WorkshopPreviewUiError = Readonly<{
  code: WorkshopPreviewUiErrorCode;
  message: string;
  retryable: boolean;
  stage: WorkshopPreviewBootstrapStage | null;
}>;

/** 「尝试自动处理」的可见结果:是否真正改变了预览。 */
export type WorkshopPreviewRepairOutcome = 'applied' | 'unchanged' | 'failed';

export type WorkshopPreviewPackageIntent = Parameters<
  WorkshopPreviewSession['setPackageIntent']
>[1];

export type WorkshopPreviewReleaseSelections = Parameters<
  WorkshopPreviewSession['hydrateReleaseDocuments']
>[0];

export type WorkshopPreviewDirectSwitchAction = Parameters<
  WorkshopPreviewSession['applyDirectSwitch']
>[0];

export type WorkshopPreviewPackageContentAction = Parameters<
  WorkshopPreviewSession['applyPackageContent']
>[2];

export type WorkshopPreviewActions = Readonly<{
  activateTavernBridge(): Promise<void>;
  start(): Promise<boolean>;
  importCardFile(file: WorkshopPreviewCardFile): Promise<boolean>;
  importTavernSnapshot(snapshot: unknown): Promise<boolean>;
  setPackageIntent(
    packageId: string,
    intent: WorkshopPreviewPackageIntent,
  ): Promise<boolean>;
  repair(): Promise<WorkshopPreviewRepairOutcome>;
  undo(): Promise<boolean>;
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
  applyTavernPrepared(
    previewId: string,
    onState?: (state: WorkshopTavernApplyStateV1) => void,
  ): Promise<boolean>;
  cancelTavernPrepared(): Promise<void>;
}>;

export type WorkshopLocalPreviewDetailsClient = Readonly<{
  loadNode: WorkshopPreviewSession['loadLocalPreviewNodeDetail'];
  loadEntryContent: WorkshopPreviewSession['loadLocalPreviewEntryContentDetail'];
}>;

export type WorkshopPreviewContextValue = Readonly<{
  state: WorkshopPreviewWorkerViewStateV4;
  revision: number;
  registrySnapshotSource: WorkshopPreviewRegistrySnapshotSourceV1 | null;
  error: WorkshopPreviewUiError | null;
  actions: WorkshopPreviewActions;
  localDetails: WorkshopLocalPreviewDetailsClient;
}>;

export type WorkshopPreviewClient = Readonly<{
  actions: WorkshopPreviewActions;
  localDetails: WorkshopLocalPreviewDetailsClient;
}>;

type WorkshopPreviewPackageIntentSummary =
  WorkshopPreviewWorkerViewStateV4['packageIntents'][number];

export type WorkshopPreviewPackageSelection = Readonly<{
  actualVersion: string | null;
  proposedVersion: string | null;
  actual: boolean;
  proposed: boolean;
  hardPinned: boolean;
  intent: WorkshopPreviewPackageIntentSummary | null;
  unsupportedCard: boolean;
}>;

type WorkshopPreviewSessionPort = Readonly<{
  getSnapshot(): WorkshopPreviewWorkerViewStateV4;
  getRevision(): number;
  getRegistrySnapshotSource(): WorkshopPreviewRegistrySnapshotSourceV1 | null;
  subscribe(listener: () => void): () => void;
  connect(): () => void;
  dispose(): void;
  start(): Promise<WorkshopPreviewWorkerViewStateV4>;
  importCardFile(
    file: WorkshopPreviewCardFile,
  ): Promise<WorkshopPreviewWorkerViewStateV4>;
  importCardBytes(
    bytes: Uint8Array,
  ): Promise<WorkshopPreviewWorkerViewStateV4>;
  importTavernSnapshot(
    snapshot: WorkshopTavernCapturedSnapshotV1,
  ): Promise<WorkshopPreviewWorkerViewStateV4>;
  setPackageIntent(
    packageId: string,
    intent: WorkshopPreviewPackageIntent,
  ): Promise<WorkshopPreviewWorkerViewStateV4>;
  repair(): Promise<WorkshopPreviewWorkerViewStateV4>;
  undo(): Promise<WorkshopPreviewWorkerViewStateV4>;
  hydrateReleaseDocuments(
    selections: WorkshopPreviewReleaseSelections,
  ): Promise<WorkshopPreviewWorkerViewStateV4>;
  applyDirectSwitch(
    action: WorkshopPreviewDirectSwitchAction,
  ): Promise<WorkshopPreviewWorkerViewStateV4>;
  applyPackageContent(
    packageId: string,
    version: string,
    operation: WorkshopPreviewPackageContentAction,
  ): Promise<WorkshopPreviewWorkerViewStateV4>;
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

const INITIAL_PREVIEW_STATE: WorkshopPreviewWorkerViewStateV4 = {
  analysis: {
    status: 'no-verdict',
    verdict: null,
    reason: 'initializing',
  },
  readOnly: false,
  card: null,
  installedReleases: [],
  packageIntents: [],
  locks: 0,
  exclusions: 0,
  undoDepth: 0,
  closure: null,
  transition: null,
  projection: createEmptyLocalPreviewProjectionV1(),
};
Object.freeze(INITIAL_PREVIEW_STATE.analysis);
Object.freeze(INITIAL_PREVIEW_STATE.installedReleases);
Object.freeze(INITIAL_PREVIEW_STATE.packageIntents);
Object.freeze(INITIAL_PREVIEW_STATE.projection);
Object.freeze(INITIAL_PREVIEW_STATE);

type WorkshopPreviewReactSnapshot = Readonly<{
  state: WorkshopPreviewWorkerViewStateV4;
  revision: number;
  registrySnapshotSource: WorkshopPreviewRegistrySnapshotSourceV1 | null;
}>;

type WorkshopTavernStoredPreparation = Readonly<{
  preview: WorkshopTavernPreparedApplyV1;
  sessionRevision: number;
  bridgeReleaseId: string;
  bridgeGeneration: number;
  bridge: WorkshopTavernBridgeClient;
}>;

const INITIAL_REACT_SNAPSHOT: WorkshopPreviewReactSnapshot = Object.freeze({
  state: INITIAL_PREVIEW_STATE,
  revision: 0,
  registrySnapshotSource: null,
});

const EMPTY_PACKAGE_SELECTION: WorkshopPreviewPackageSelection = Object.freeze({
  actualVersion: null,
  proposedVersion: null,
  actual: false,
  proposed: false,
  hardPinned: false,
  intent: null,
  unsupportedCard: false,
});

const UNSUPPORTED_EMPTY_PACKAGE_SELECTION: WorkshopPreviewPackageSelection =
  Object.freeze({
    ...EMPTY_PACKAGE_SELECTION,
    unsupportedCard: true,
  });

const CHECK_INCOMPLETE_PRESENTATION =
  localPreviewAnalysisPresentationV1['check-incomplete'];

const UI_ERRORS = Object.freeze({
  cardInvalid: Object.freeze({
    code: 'card-invalid',
    message: '无法读取该角色卡，请检查文件后重试。',
    retryable: true,
    stage: null,
  }),
  registryUnavailable: Object.freeze({
    code: 'registry-unavailable',
    message: '暂时无法加载公开目录，仍可查看角色卡中的已安装内容。',
    retryable: true,
    stage: null,
  }),
  snapshotExpired: Object.freeze({
    code: 'snapshot-expired',
    message: '内容已更新，请刷新页面后重试。',
    retryable: false,
    stage: null,
  }),
  sessionEnded: Object.freeze({
    code: 'session-ended',
    message: '预览已结束，请刷新页面后重试。',
    retryable: false,
    stage: null,
  }),
  applyOutcomeUnknown: Object.freeze({
    code: 'apply-outcome-unknown',
    message: '应用结果未知，可能已部分写入；本次会话已失效，请重新加载 Tavern 后核对。',
    retryable: false,
    stage: null,
  }),
  checkIncomplete: Object.freeze({
    code: 'check-incomplete',
    message: `${CHECK_INCOMPLETE_PRESENTATION.title}，${CHECK_INCOMPLETE_PRESENTATION.description}`,
    retryable: true,
    stage: null,
  }),
} satisfies Record<string, WorkshopPreviewUiError>);

function toPrivacySafeError(error: unknown): WorkshopPreviewUiError | null {
  if (error instanceof WorkshopPreviewActionSupersededError) return null;
  if (
    typeof error === 'object'
    && error !== null
    && 'controllerCode' in error
    && error.controllerCode === 'apply-outcome-unknown'
  ) {
    return UI_ERRORS.applyOutcomeUnknown;
  }
  if (
    error instanceof WorkshopPreviewSessionTerminatedError
    || error instanceof WorkshopPreviewWorkerProtocolError
  ) {
    return UI_ERRORS.sessionEnded;
  }
  const workerCode = error instanceof WorkshopPreviewWorkerActionError
    ? error.workerCode
    : error instanceof WorkshopPreviewBootstrapError
      ? error.workerCode
      : null;
  let presentation: WorkshopPreviewUiError | null = null;
  if (workerCode !== null) {
    if (workerCode === 'CARD_INVALID') presentation = UI_ERRORS.cardInvalid;
    if (
      workerCode === 'REGISTRY_INVALID'
      || workerCode === 'REGISTRY_NOT_READY'
    ) {
      presentation = UI_ERRORS.registryUnavailable;
    }
    if (
      workerCode === 'SNAPSHOT_EXPIRED'
      || workerCode === 'READ_ONLY'
    ) {
      presentation = UI_ERRORS.snapshotExpired;
    }
  }
  presentation ??= UI_ERRORS.checkIncomplete;
  return error instanceof WorkshopPreviewBootstrapError
    ? Object.freeze({
        ...presentation,
        retryable: error.retryable,
        stage: error.stage,
      })
    : presentation;
}

class WorkshopPreviewReactStore {
  readonly #createSession: WorkshopPreviewSessionFactory;
  readonly #setError: (error: WorkshopPreviewUiError | null) => void;
  readonly #artifactAuthorization:
    WorkshopPreviewArtifactAuthorizationPort | null;
  readonly #lifecycleTarget: WorkshopPreviewPageLifecycleTarget | null;
  readonly #listeners = new Set<() => void>();
  readonly #packageListeners = new Map<string, Set<() => void>>();
  #actionGeneration = 0;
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
  #tavernPrepared: WorkshopTavernStoredPreparation | null = null;
  #activeTavernBridge: WorkshopTavernBridgeClient | null = null;
  #tavernBridgePromise: Promise<WorkshopTavernBridgeClient> | null = null;
  #artifactAbortController: AbortController | null = null;
  #artifactClient: WorkshopPrivateArtifactClient | null = null;
  readonly actions: WorkshopPreviewActions;
  readonly localDetails: WorkshopLocalPreviewDetailsClient;

  constructor(
    createSession: WorkshopPreviewSessionFactory,
    setError: (error: WorkshopPreviewUiError | null) => void,
    artifactAuthorization: WorkshopPreviewArtifactAuthorizationPort | null,
    lifecycleTarget: WorkshopPreviewPageLifecycleTarget | null,
  ) {
    this.#createSession = createSession;
    this.#setError = setError;
    this.#artifactAuthorization = artifactAuthorization;
    this.#lifecycleTarget = lifecycleTarget;
    this.actions = Object.freeze({
      activateTavernBridge: () => this.#activateTavernBridge(),
      start: () => this.#runAction((session) => session.start()),
      importCardFile: (file) => {
        this.#tavernSnapshotId = null;
        return this.#runAction((session) => session.importCardFile(file));
      },
      importTavernSnapshot: (snapshot) => this.#importTavernSnapshot(snapshot),
      setPackageIntent: (packageId, intent) => this.#runAction(
        (session) => session.setPackageIntent(packageId, intent),
      ),
      repair: () => this.#runRepairAction(),
      undo: () => this.#runAction((session) => session.undo()),
      hydrateReleaseDocuments: (selections) => this.#runAction(
        (session) => session.hydrateReleaseDocuments(selections),
      ),
      applyDirectSwitch: (action) => this.#runAction(
        (session) => session.applyDirectSwitch(action),
      ),
      applyPackageContent: (packageId, version, operation) => this.#runAction(
        (session) => session.applyPackageContent(
          packageId,
          version,
          operation,
        ),
      ),
      prepareTavernApply: () => this.#prepareTavernApply(),
      applyTavernPrepared: (previewId, onState) => (
        this.#applyTavernPrepared(previewId, onState)
      ),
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

  getPackageSelection(packageId: string): WorkshopPreviewPackageSelection {
    return this.#packageSelections.get(packageId)
      ?? (
        this.#unsupportedCard
          ? UNSUPPORTED_EMPTY_PACKAGE_SELECTION
          : EMPTY_PACKAGE_SELECTION
      );
  }

  getServerPackageSelection(
    _packageId: string,
  ): WorkshopPreviewPackageSelection {
    return EMPTY_PACKAGE_SELECTION;
  }

  subscribePackageSelection(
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
      if (listeners.size === 0) this.#packageListeners.delete(packageId);
    };
  }

  readonly #onPageHide = (_event: PageTransitionEvent): void => {
    this.#documentActive = false;
    this.#pageActive = false;
    this.#actionGeneration += 1;
    this.#scrubTavernStateInBackground({
      clearSnapshot: true,
      cancelPrepared: true,
    });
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
      this.#scrubTavernStateInBackground({
        clearSnapshot: true,
        cancelPrepared: true,
      });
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

  async #activateTavernBridge(): Promise<void> {
    await this.#getActivatedTavernBridge();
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
          throw new WorkshopPreviewBootstrapError('session-create');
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
            this.#notifyPackageSelections(changedPackageIds);
            if (changed) this.#notify();
          });
          this.#disconnectSession = session.connect();
          this.#sessionPromise = null;
          const { changed, changedPackageIds } = this.#syncSnapshot();
          if (!this.#isSessionWritable(session)) {
            this.#invalidateTerminalSession();
          }
          this.#notifyPackageSelections(changedPackageIds);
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
    if (
      this.#snapshot.state === state
      && this.#snapshot.revision === revision
      && this.#snapshot.registrySnapshotSource === registrySnapshotSource
    ) {
      return { changed: false, changedPackageIds: [] };
    }
    const changedPackageIds = this.#indexPackageSelections(state);
    this.#snapshot = Object.freeze({
      state,
      revision,
      registrySnapshotSource,
    });
    return { changed: true, changedPackageIds };
  }

  #indexPackageSelections(
    state: WorkshopPreviewWorkerViewStateV4,
  ): readonly string[] {
    const nodesByPackageId = new Map<string, Readonly<{
      actualVersion: string | null;
      proposedVersion: string | null;
      actual: boolean;
      proposed: boolean;
      hardPinned: boolean;
    }>>();
    for (const node of state.projection.graph.nodes) {
      if (node.kind !== 'package') continue;
      nodesByPackageId.set(node.ownerId, Object.freeze({
        actualVersion: node.versions.actual,
        proposedVersion: node.versions.proposed,
        actual: node.membership.actual,
        proposed: node.membership.proposed,
        hardPinned: node.hardPinned,
      }));
    }
    const intentsByPackageId = new Map(
      state.packageIntents.map((intent) => [intent.packageId, intent] as const),
    );
    const unsupportedCard = state.card?.status === 'unsupported-card';
    const packageIds = new Set([
      ...this.#packageSelections.keys(),
      ...nodesByPackageId.keys(),
      ...intentsByPackageId.keys(),
    ]);
    if (unsupportedCard !== this.#unsupportedCard) {
      for (const packageId of this.#packageListeners.keys()) {
        packageIds.add(packageId);
      }
    }

    const nextSelections = new Map<string, WorkshopPreviewPackageSelection>();
    const changedPackageIds: string[] = [];
    for (const packageId of packageIds) {
      const node = nodesByPackageId.get(packageId);
      const intent = intentsByPackageId.get(packageId) ?? null;
      const previous = this.getPackageSelection(packageId);
      const next: WorkshopPreviewPackageSelection = Object.freeze({
        actualVersion: node?.actualVersion ?? null,
        proposedVersion: node?.proposedVersion ?? null,
        actual: node?.actual ?? false,
        proposed: node?.proposed ?? false,
        hardPinned: node?.hardPinned ?? false,
        intent,
        unsupportedCard,
      });
      const stable = equalPackageSelection(previous, next) ? previous : next;
      if (stable !== previous) changedPackageIds.push(packageId);
      if (node !== undefined || intent !== null) {
        nextSelections.set(packageId, stable);
      }
    }
    this.#packageSelections = nextSelections;
    this.#unsupportedCard = unsupportedCard;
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

  #notifyPackageSelections(packageIds: readonly string[]): void {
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

  async #runAction(
    operation: (
      session: WorkshopPreviewSessionPort,
    ) => Promise<WorkshopPreviewWorkerViewStateV4>,
  ): Promise<boolean> {
    this.#scrubTavernStateInBackground({
      clearSnapshot: false,
      cancelPrepared: true,
    });
    const generation = ++this.#actionGeneration;
    if (this.#mounted && this.#pageActive) this.#setError(null);
    try {
      const session = await this.#getSession();
      this.#assertActionCurrent(generation, session);
      await operation(session);
      this.#assertActionCurrent(generation, session);
      return true;
    } catch (actionError) {
      const safeError = toPrivacySafeError(actionError);
      if (
        safeError
        && this.#mounted
        && this.#pageActive
        && this.#actionGeneration === generation
      ) {
        this.#setError(safeError);
      }
      return false;
    }
  }

  /**
   * The undo-depth delta between before and after an auto-resolve is the
   * visible-change signal: the Worker skips the undo frame for no-op commits
   * (visible state unchanged), so an unchanged depth means nothing was
   * adjustable this run.
   */
  async #runRepairAction(): Promise<WorkshopPreviewRepairOutcome> {
    this.#scrubTavernStateInBackground({
      clearSnapshot: false,
      cancelPrepared: true,
    });
    const generation = ++this.#actionGeneration;
    if (this.#mounted && this.#pageActive) this.#setError(null);
    try {
      const session = await this.#getSession();
      this.#assertActionCurrent(generation, session);
      const before = session.getSnapshot();
      await session.repair();
      this.#assertActionCurrent(generation, session);
      const after = session.getSnapshot();
      return after.undoDepth === before.undoDepth ? 'unchanged' : 'applied';
    } catch (actionError) {
      const safeError = toPrivacySafeError(actionError);
      if (
        safeError
        && this.#mounted
        && this.#pageActive
        && this.#actionGeneration === generation
      ) {
        this.#setError(safeError);
      }
      return 'failed';
    }
  }

  async #importTavernSnapshot(snapshotInput: unknown): Promise<boolean> {
    if (
      typeof snapshotInput !== 'object'
      || snapshotInput === null
      || !('snapshotId' in snapshotInput)
      || typeof snapshotInput.snapshotId !== 'string'
      || !('snapshotBytes' in snapshotInput)
      || !(snapshotInput.snapshotBytes instanceof Uint8Array)
    ) {
      if (this.#mounted) this.#setError(UI_ERRORS.cardInvalid);
      return false;
    }
    const snapshot: WorkshopTavernCapturedSnapshotV1 = Object.freeze({
      snapshotId: snapshotInput.snapshotId,
      snapshotBytes: snapshotInput.snapshotBytes,
    });
    const success = await this.#runAction(
      (session) => session.importTavernSnapshot(snapshot),
    );
    if (success) this.#tavernSnapshotId = snapshot.snapshotId;
    return success;
  }

  async #prepareTavernApply():
    Promise<WorkshopTavernPreparedApplyV1 | null> {
    this.#scrubTavernStateInBackground({
      clearSnapshot: false,
      cancelPrepared: true,
    });
    const generation = ++this.#actionGeneration;
    const snapshotId = this.#tavernSnapshotId;
    if (!snapshotId) {
      if (this.#mounted && this.#pageActive) {
        this.#setError(UI_ERRORS.checkIncomplete);
      }
      return null;
    }
    if (!this.#mounted || !this.#pageActive) return null;
    this.#setError(null);
    const controller = new AbortController();
    this.#artifactAbortController = controller;
    let bridge: WorkshopTavernBridgeClient | null = null;
    try {
      const [
        session,
        activatedBridge,
        { createWorkshopTavernApplyPreparation },
      ] = await Promise.all([
        this.#getSession(),
        this.#getActivatedTavernBridge(),
        import('@/modules/local-preview/client/tavern-apply-client'),
      ]);
      const sessionRevision = session.getRevision();
      this.#assertTavernActionCurrent(
        generation,
        session,
        sessionRevision,
      );
      bridge = activatedBridge;
      this.#activeTavernBridge = bridge;
      const bridgeState = bridge.getSnapshot();
      if (bridgeState.status !== 'ready') {
        throw new WorkshopPreviewWorkerProtocolError();
      }
      this.#assertTavernActionCurrent(
        generation,
        session,
        sessionRevision,
        bridge,
        bridgeState,
      );
      const draft = await session.createTavernApplyPlan(snapshotId);
      this.#assertTavernActionCurrent(
        generation,
        session,
        sessionRevision,
        bridge,
        bridgeState,
      );
      const preparation = createWorkshopTavernApplyPreparation(draft);
      let artifactClient: WorkshopPrivateArtifactClient | null = null;
      if (preparation.downloads.length > 0) {
        const artifactAuthorization = this.#artifactAuthorization;
        if (!artifactAuthorization) return null;
        const authorized = await artifactAuthorization.require();
        this.#assertTavernActionCurrent(
          generation,
          session,
          sessionRevision,
          bridge,
          bridgeState,
        );
        if (!authorized) {
          return null;
        }
        const { createWorkshopPrivateArtifactClient } = await import(
          '@/modules/local-preview/client/private-artifact-fetch'
        );
        this.#assertTavernActionCurrent(
          generation,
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
      this.#assertTavernActionCurrent(
        generation,
        session,
        sessionRevision,
        bridge,
        bridgeState,
      );
      const artifacts: WorkshopTavernArtifactTransferV1[] = [];
      for (const download of preparation.downloads) {
        if (!artifactClient) throw new WorkshopPreviewWorkerProtocolError();
        const artifact = await artifactClient.download({
          ...download,
          signal: controller.signal,
        });
        this.#assertTavernActionCurrent(
          generation,
          session,
          sessionRevision,
          bridge,
          bridgeState,
        );
        artifacts.push(artifact);
      }
      const preview = await bridge.prepareApply(preparation.plan, artifacts);
      this.#assertTavernActionCurrent(
        generation,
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
        sessionRevision,
        bridgeReleaseId: bridgeState.releaseId,
        bridgeGeneration: bridgeState.generation,
        bridge,
      });
      return preview;
    } catch (error) {
      if (bridge) {
        void bridge.cancelPrepared().catch(() => undefined);
      }
      const safeError = toPrivacySafeError(error);
      if (
        safeError
        && this.#mounted
        && this.#pageActive
        && this.#actionGeneration === generation
      ) {
        this.#setError(safeError);
      }
      return null;
    } finally {
      if (this.#artifactAbortController === controller) {
        this.#artifactAbortController = null;
      }
      if (this.#activeTavernBridge === bridge) {
        this.#activeTavernBridge = null;
      }
    }
  }

  async #applyTavernPrepared(
    previewId: string,
    onState?: (state: WorkshopTavernApplyStateV1) => void,
  ): Promise<boolean> {
    const generation = ++this.#actionGeneration;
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
        this.#setError(UI_ERRORS.checkIncomplete);
      }
      return false;
    }
    this.#setError(null);
    const bridge = prepared.bridge;
    this.#activeTavernBridge = bridge;
    try {
      const bridgeState = bridge.getSnapshot();
      if (
        bridgeState.status !== 'ready'
        || bridgeState.releaseId !== prepared.bridgeReleaseId
        || bridgeState.generation !== prepared.bridgeGeneration
      ) {
        throw new WorkshopPreviewWorkerProtocolError();
      }
      this.#assertTavernActionCurrent(
        generation,
        session,
        prepared.sessionRevision,
        bridge,
        bridgeState,
        prepared,
      );
      const result = await bridge.applyPrepared(
        previewId,
        onState
          ? (state) => {
              try {
                this.#assertTavernActionCurrent(
                  generation,
                  session,
                  prepared.sessionRevision,
                  bridge,
                  bridgeState,
                  prepared,
                );
                onState(state);
              } catch {
                // A stale apply must not publish progress into a new UI lifetime.
              }
            }
          : undefined,
      );
      this.#assertTavernActionCurrent(
        generation,
        session,
        prepared.sessionRevision,
        bridge,
        bridgeState,
        prepared,
      );
      if (result.snapshotId !== prepared.preview.snapshotId) {
        throw new WorkshopPreviewWorkerProtocolError();
      }
      this.#tavernPrepared = null;
      this.#tavernSnapshotId = null;
      return true;
    } catch (error) {
      if (this.#tavernPrepared === prepared) {
        this.#tavernPrepared = null;
      }
      void bridge.cancelPrepared().catch(() => undefined);
      const safeError = toPrivacySafeError(error);
      if (
        safeError
        && this.#mounted
        && this.#pageActive
        && this.#actionGeneration === generation
      ) {
        this.#setError(safeError);
      }
      return false;
    } finally {
      if (this.#activeTavernBridge === bridge) {
        this.#activeTavernBridge = null;
      }
    }
  }

  async #cancelTavernPrepared(): Promise<void> {
    this.#actionGeneration += 1;
    const cancellations = this.#scrubTavernState({
      clearSnapshot: false,
      cancelPrepared: true,
    });
    await Promise.allSettled(cancellations);
  }

  #scrubTavernState(options: Readonly<{
    clearSnapshot: boolean;
    cancelPrepared: boolean;
  }>): readonly Promise<void>[] {
    this.#artifactAbortController?.abort();
    this.#artifactAbortController = null;
    const bridges = new Set<WorkshopTavernBridgeClient>();
    if (options.cancelPrepared) {
      if (this.#activeTavernBridge) bridges.add(this.#activeTavernBridge);
      if (this.#tavernPrepared) bridges.add(this.#tavernPrepared.bridge);
    }
    this.#activeTavernBridge = null;
    this.#tavernPrepared = null;
    if (options.clearSnapshot) this.#tavernSnapshotId = null;
    return [...bridges].map((bridge) => (
      bridge.cancelPrepared().catch(() => undefined)
    ));
  }

  #scrubTavernStateInBackground(options: Readonly<{
    clearSnapshot: boolean;
    cancelPrepared: boolean;
  }>): void {
    void Promise.allSettled(this.#scrubTavernState(options));
  }

  #assertTavernActionCurrent(
    generation: number,
    session: WorkshopPreviewSessionPort,
    sessionRevision: number,
    bridge?: WorkshopTavernBridgeClient,
    expectedBridge?: Readonly<{
      status: 'ready';
      releaseId: string;
      generation: number;
    }>,
    expectedPrepared?: WorkshopTavernStoredPreparation,
  ): void {
    if (
      !this.#mounted
      || !this.#pageActive
      || this.#actionGeneration !== generation
      || this.#session !== session
      || session.getRevision() !== sessionRevision
      || !this.#isSessionWritable(session)
      || (expectedPrepared && this.#tavernPrepared !== expectedPrepared)
    ) {
      throw new WorkshopPreviewActionSupersededError();
    }
    if (!bridge || !expectedBridge) return;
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

function equalPackageSelection(
  left: WorkshopPreviewPackageSelection,
  right: WorkshopPreviewPackageSelection,
): boolean {
  return left.actualVersion === right.actualVersion
    && left.proposedVersion === right.proposedVersion
    && left.actual === right.actual
    && left.proposed === right.proposed
    && left.hardPinned === right.hardPinned
    && left.unsupportedCard === right.unsupportedCard
    && left.intent?.operation === right.intent?.operation
    && left.intent?.version === right.intent?.version;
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
  const [error, setError] = useState<WorkshopPreviewUiError | null>(null);
  const [store] = useState(() => new WorkshopPreviewReactStore(
    createSession,
    setError,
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
    error,
    localDetails: store.localDetails,
    revision: snapshot.revision,
    registrySnapshotSource: snapshot.registrySnapshotSource,
    state: snapshot.state,
  }), [error, snapshot, store]);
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

export function useWorkshopPreviewPackageSelection(
  packageId: string,
): WorkshopPreviewPackageSelection {
  const store = useContext(WorkshopPreviewPackageStoreContext);
  if (!store) {
    throw new Error(
      'useWorkshopPreviewPackageSelection must be used within WorkshopPreviewProvider',
    );
  }
  const subscribe = useCallback(
    (listener: () => void) => store.subscribePackageSelection(
      packageId,
      listener,
    ),
    [packageId, store],
  );
  const getSnapshot = useCallback(
    () => store.getPackageSelection(packageId),
    [packageId, store],
  );
  const getServerSnapshot = useCallback(
    () => store.getServerPackageSelection(packageId),
    [packageId, store],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
