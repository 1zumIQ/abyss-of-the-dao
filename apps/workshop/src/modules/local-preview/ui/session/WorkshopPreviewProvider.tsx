'use client';

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import {
  WorkshopPreviewActionSupersededError,
  WorkshopPreviewSessionTerminatedError,
  WorkshopPreviewWorkerActionError,
  WorkshopPreviewWorkerProtocolError,
  type WorkshopPreviewCardFile,
  type WorkshopPreviewRegistrySnapshotSourceV1,
  type WorkshopPreviewSession,
} from '@/modules/local-preview/client';
import {
  createEmptyWorkshopPreviewWorkerProjectionV2,
  workshopPreviewWorkerViewStateSchemaV4,
  type WorkshopConsumerRegistryQueryResultV1,
  type WorkshopConsumerRegistryQueryV1,
  type WorkshopPreviewWorkerViewStateV4,
} from '@/modules/local-preview/worker';
import { createBrowserWorkshopPreviewSession } from './create-workshop-preview-session';

export type WorkshopPreviewUiErrorCode =
  | 'card-invalid'
  | 'registry-unavailable'
  | 'snapshot-expired'
  | 'session-ended'
  | 'check-incomplete';

export type WorkshopPreviewUiError = Readonly<{
  code: WorkshopPreviewUiErrorCode;
  message: string;
}>;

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
  start(): Promise<boolean>;
  importCardFile(file: WorkshopPreviewCardFile): Promise<boolean>;
  setPackageIntent(
    packageId: string,
    intent: WorkshopPreviewPackageIntent,
  ): Promise<boolean>;
  repair(): Promise<boolean>;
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
}>;

export type WorkshopConsumerRegistryClient = Readonly<{
  query(
    query: WorkshopConsumerRegistryQueryV1,
  ): Promise<WorkshopConsumerRegistryQueryResultV1>;
}>;

export type WorkshopConsumerReleaseContentClient = Readonly<{
  open: WorkshopPreviewSession['openConsumerReleaseContent'];
  query: WorkshopPreviewSession['queryConsumerReleaseContent'];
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
  consumerRegistry: WorkshopConsumerRegistryClient;
  releaseContent: WorkshopConsumerReleaseContentClient;
  localDetails: WorkshopLocalPreviewDetailsClient;
}>;

type WorkshopPreviewSessionPort = Readonly<{
  getSnapshot(): WorkshopPreviewWorkerViewStateV4;
  getRevision(): number;
  getRegistrySnapshotSource(): WorkshopPreviewRegistrySnapshotSourceV1 | null;
  subscribe(listener: () => void): () => void;
  connect(): () => void;
  start(): Promise<WorkshopPreviewWorkerViewStateV4>;
  importCardFile(
    file: WorkshopPreviewCardFile,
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
  queryConsumerRegistry(
    query: WorkshopConsumerRegistryQueryV1,
  ): Promise<WorkshopConsumerRegistryQueryResultV1>;
  openConsumerReleaseContent: WorkshopConsumerReleaseContentClient['open'];
  queryConsumerReleaseContent: WorkshopConsumerReleaseContentClient['query'];
  loadLocalPreviewNodeDetail: WorkshopLocalPreviewDetailsClient['loadNode'];
  loadLocalPreviewEntryContentDetail:
    WorkshopLocalPreviewDetailsClient['loadEntryContent'];
}>;

export type WorkshopPreviewSessionFactory = () => WorkshopPreviewSessionPort;

const INITIAL_PREVIEW_STATE = workshopPreviewWorkerViewStateSchemaV4.parse({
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
  projection: createEmptyWorkshopPreviewWorkerProjectionV2(),
});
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

const INITIAL_REACT_SNAPSHOT: WorkshopPreviewReactSnapshot = Object.freeze({
  state: INITIAL_PREVIEW_STATE,
  revision: 0,
  registrySnapshotSource: null,
});

const UI_ERRORS = Object.freeze({
  cardInvalid: Object.freeze({
    code: 'card-invalid',
    message: '无法读取该角色卡，请检查文件后重试。',
  }),
  registryUnavailable: Object.freeze({
    code: 'registry-unavailable',
    message: '暂时无法读取可验证的公开内容；仍可导入角色卡进行通用只读预览。',
  }),
  snapshotExpired: Object.freeze({
    code: 'snapshot-expired',
    message: '本次内容快照已过期，请刷新页面后重试。',
  }),
  sessionEnded: Object.freeze({
    code: 'session-ended',
    message: '本地预览会话已结束，请刷新页面后重试。',
  }),
  checkIncomplete: Object.freeze({
    code: 'check-incomplete',
    message: '本次本地检查未能完成，请重试。',
  }),
} satisfies Record<string, WorkshopPreviewUiError>);

function toPrivacySafeError(error: unknown): WorkshopPreviewUiError | null {
  if (error instanceof WorkshopPreviewActionSupersededError) return null;
  if (
    error instanceof WorkshopPreviewSessionTerminatedError
    || error instanceof WorkshopPreviewWorkerProtocolError
  ) {
    return UI_ERRORS.sessionEnded;
  }
  if (error instanceof WorkshopPreviewWorkerActionError) {
    if (error.workerCode === 'CARD_INVALID') return UI_ERRORS.cardInvalid;
    if (
      error.workerCode === 'REGISTRY_INVALID'
      || error.workerCode === 'REGISTRY_NOT_READY'
    ) {
      return UI_ERRORS.registryUnavailable;
    }
    if (
      error.workerCode === 'SNAPSHOT_EXPIRED'
      || error.workerCode === 'READ_ONLY'
    ) {
      return UI_ERRORS.snapshotExpired;
    }
  }
  return UI_ERRORS.checkIncomplete;
}

class WorkshopPreviewReactStore {
  readonly #createSession: WorkshopPreviewSessionFactory;
  readonly #setError: (error: WorkshopPreviewUiError | null) => void;
  #actionGeneration = 0;
  #mounted = false;
  #session: WorkshopPreviewSessionPort | null = null;
  #snapshot = INITIAL_REACT_SNAPSHOT;
  readonly actions: WorkshopPreviewActions;
  readonly consumerRegistry: WorkshopConsumerRegistryClient;
  readonly releaseContent: WorkshopConsumerReleaseContentClient;
  readonly localDetails: WorkshopLocalPreviewDetailsClient;

  constructor(
    createSession: WorkshopPreviewSessionFactory,
    setError: (error: WorkshopPreviewUiError | null) => void,
  ) {
    this.#createSession = createSession;
    this.#setError = setError;
    this.actions = Object.freeze({
      start: () => this.#runAction((session) => session.start()),
      importCardFile: (file) => this.#runAction(
        (session) => session.importCardFile(file),
      ),
      setPackageIntent: (packageId, intent) => this.#runAction(
        (session) => session.setPackageIntent(packageId, intent),
      ),
      repair: () => this.#runAction((session) => session.repair()),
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
    });
    this.consumerRegistry = Object.freeze({
      query: (query) => this.getSession().queryConsumerRegistry(query),
    });
    this.releaseContent = Object.freeze({
      open: (packageId, version, options) => (
        this.getSession().openConsumerReleaseContent(packageId, version, options)
      ),
      query: (packageId, version, view, options) => (
        this.getSession().queryConsumerReleaseContent(
          packageId,
          version,
          view,
          options,
        )
      ),
    });
    this.localDetails = Object.freeze({
      loadNode: (input, options) => (
        this.getSession().loadLocalPreviewNodeDetail(input, options)
      ),
      loadEntryContent: (input, options) => (
        this.getSession().loadLocalPreviewEntryContentDetail(input, options)
      ),
    });
  }

  readonly getSnapshot = (): WorkshopPreviewReactSnapshot => {
    if (!this.#session) return INITIAL_REACT_SNAPSHOT;
    const state = this.#session.getSnapshot();
    const revision = this.#session.getRevision();
    const registrySnapshotSource = this.#session.getRegistrySnapshotSource();
    if (
      this.#snapshot.state !== state
      || this.#snapshot.revision !== revision
      || this.#snapshot.registrySnapshotSource !== registrySnapshotSource
    ) {
      this.#snapshot = Object.freeze({
        state,
        revision,
        registrySnapshotSource,
      });
    }
    return this.#snapshot;
  };

  readonly getServerSnapshot = (): WorkshopPreviewReactSnapshot => (
    INITIAL_REACT_SNAPSHOT
  );

  readonly subscribe = (listener: () => void): (() => void) => (
    this.getSession().subscribe(listener)
  );

  getSession(): WorkshopPreviewSessionPort {
    this.#session ??= this.#createSession();
    return this.#session;
  }

  connect(): () => void {
    this.#mounted = true;
    const disconnect = this.getSession().connect();
    void this.actions.start();
    return () => {
      this.#mounted = false;
      this.#actionGeneration += 1;
      disconnect();
    };
  }

  async #runAction(
    operation: (
      session: WorkshopPreviewSessionPort,
    ) => Promise<WorkshopPreviewWorkerViewStateV4>,
  ): Promise<boolean> {
    const generation = ++this.#actionGeneration;
    if (this.#mounted) this.#setError(null);
    try {
      await operation(this.getSession());
      return true;
    } catch (actionError) {
      const safeError = toPrivacySafeError(actionError);
      if (
        safeError
        && this.#mounted
        && this.#actionGeneration === generation
      ) {
        this.#setError(safeError);
      }
      return false;
    }
  }
}

const WorkshopPreviewContext = createContext<WorkshopPreviewContextValue | null>(
  null,
);

type WorkshopPreviewSessionBoundaryProps = Readonly<{
  children: ReactNode;
  createSession: WorkshopPreviewSessionFactory;
}>;

/** Internal injection seam used to verify the real session lifecycle. */
export function WorkshopPreviewSessionBoundary({
  children,
  createSession,
}: WorkshopPreviewSessionBoundaryProps) {
  const [error, setError] = useState<WorkshopPreviewUiError | null>(null);
  const [store] = useState(() => new WorkshopPreviewReactStore(
    createSession,
    setError,
  ));
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );

  useEffect(() => store.connect(), [store]);

  const value = useMemo<WorkshopPreviewContextValue>(() => Object.freeze({
    actions: store.actions,
    consumerRegistry: store.consumerRegistry,
    error,
    releaseContent: store.releaseContent,
    localDetails: store.localDetails,
    revision: snapshot.revision,
    registrySnapshotSource: snapshot.registrySnapshotSource,
    state: snapshot.state,
  }), [error, snapshot, store]);

  return (
    <WorkshopPreviewContext.Provider value={value}>
      {children}
    </WorkshopPreviewContext.Provider>
  );
}

export function WorkshopPreviewProvider({ children }: Readonly<{
  children: ReactNode;
}>) {
  return (
    <WorkshopPreviewSessionBoundary
      createSession={createBrowserWorkshopPreviewSession}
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
