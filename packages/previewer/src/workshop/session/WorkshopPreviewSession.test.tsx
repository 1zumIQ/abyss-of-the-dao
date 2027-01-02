import { tavernApplyResponseFor } from '../../../testing/tavern-apply';
/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode, type ComponentProps, type ReactNode } from 'react';
import { usePackageInstallationState } from './usePackageInstallationState';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { workshopTavernImportSettledCodec } from '@daoyuan/domain/tavern';
import { diagnosticsMessages, uiMessages } from '@daoyuan/ui/messages';
import { ToastProvider } from '@daoyuan/ui/toast';
import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { WorkshopTavernApplyController } from './tavern-apply-controller';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

/** Each test's virtual clock; the preview boundary runs its deadlines on it. */
const clock = installEffectTestClock();
const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: ToastProvider });

const observability = vi.hoisted(() => ({
  reportWorkshopClientFailure: vi.fn<typeof import('@daoyuan/workshop-observability/browser-reporter').reportWorkshopClientFailure>(),
  reportWorkshopClientWatermark: vi.fn(),
}));

const privateArtifacts = vi.hoisted(() => ({
  download: vi.fn<WorkshopPrivateArtifactClient['download']>(),
  /** The options each artifact client was created with. */
  clientOptions: [] as unknown[],
}));

const tavernBridge = vi.hoisted(() => {
  const finalSnapshotBytes = new Uint8Array([7, 8, 9]);
  const listeners = new Set<() => void>();
  const terminalListeners = new Set<Parameters<WorkshopTavernBridgeClient['subscribeMutationTerminals']>[0]>();
  let state: WorkshopTavernBridgeState = {
    status: 'ready' as const,
    releaseId: 'release-test',
    generation: 1,
    dismissible: true,
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const getState = () => state;
  const client = {
    connect: vi.fn(() => () => undefined),
    subscribe: vi.fn(subscribe),
    getSnapshot: vi.fn(getState),
    captureSnapshot: vi.fn<WorkshopTavernBridgeClient['captureSnapshot']>(async () => ({
      snapshotId: 'snapshot-test',
      snapshotBytes: new Uint8Array([1]),
    })),
    prepareApply: vi.fn<WorkshopTavernBridgeClient['prepareApply']>(async (plan) => ({
      snapshotId: plan.snapshotId,
      previewId: 'preview-test',
      planHash: 'a'.repeat(64),
    })),
    applyPrepared: vi.fn<WorkshopTavernBridgeClient['applyPrepared']>(async () => ({
      sourceSnapshotId: 'snapshot-test',
      snapshotId: 'snapshot-final',
      snapshotBytes: finalSnapshotBytes,
      partial: false as const,
    })),
    cancelPrepared: vi.fn<WorkshopTavernBridgeClient['cancelPrepared']>(
      async () => undefined,
    ),
    subscribeCancellations: vi.fn(() => () => undefined),
    subscribeMutationTerminals: vi.fn<WorkshopTavernBridgeClient['subscribeMutationTerminals']>(
      (listener) => {
        terminalListeners.add(listener);
        return () => terminalListeners.delete(listener);
      },
    ),
  };
  return {
    client,
    emitMutationTerminal(terminal: Parameters<Parameters<WorkshopTavernBridgeClient['subscribeMutationTerminals']>[0]>[0]) {
      for (const listener of terminalListeners) listener(terminal);
    },
    finalSnapshotBytes,
    getState,
    subscribe,
    publish(next: WorkshopTavernBridgeState) {
      state = next;
      for (const listener of listeners) listener();
    },
    resetState() {
      state = {
        status: 'ready',
        releaseId: 'release-test',
        generation: 1,
        dismissible: true,
      };
      listeners.clear();
    },
  };
});

// The real reporter names and describes each failure; the spies record what was reported.
vi.mock('@daoyuan/workshop-observability/browser-reporter', async (importOriginal) => {
  const original = await importOriginal<typeof import('@daoyuan/workshop-observability/browser-reporter')>();
  observability.reportWorkshopClientFailure.mockImplementation((error, context, options) => (
    original.reportWorkshopClientFailure(error, context, { ...options, logToConsole: false })
  ));
  return { ...original, ...observability };
});
vi.mock(
  '@daoyuan/previewer/workshop/client/private-artifact-fetch',
  async (importOriginal) => {
    const original = await importOriginal<typeof import('@daoyuan/previewer/workshop/client/private-artifact-fetch')>();
    return {
      ...original,
      createWorkshopPrivateArtifactClient: (
        options: Parameters<typeof original.createWorkshopPrivateArtifactClient>[0],
      ) => {
        privateArtifacts.clientOptions.push(options);
        return Object.freeze({ download: privateArtifacts.download });
      },
    };
  },
);
vi.mock('@daoyuan/previewer/workshop/client/tavern-bridge', async (importOriginal) => ({
  ...(await importOriginal()),
  activateBrowserWorkshopTavernBridgeForDocument: vi.fn(),
  getBrowserWorkshopTavernBridgeClient: () => tavernBridge.client,
}));

import {
  WorkshopPreviewActionSupersededError,
  WorkshopPreviewBootstrapError,
  WorkshopPreviewWorkerActionError,
} from '@daoyuan/previewer/workshop/client/errors';
import {
  WorkshopPreviewSession,
  type WorkshopPreviewWorkerLike,
} from '@daoyuan/previewer/workshop/client/session';
import {
  type WorkshopTavernBridgeClient,
  type WorkshopTavernBridgeState,
} from '@daoyuan/previewer/workshop/client/tavern-bridge';
import type {
  WorkshopPrivateArtifactClient,
} from '@daoyuan/previewer/workshop/client/private-artifact-fetch';
import { testRegistryFailurePresenter } from '../../../testing/registry-presentation';
import {
  WorkshopPrivateArtifactReadError,
  WorkshopPreviewImportError,
  WorkshopTavernBridgeActionError,
  WorkshopTavernBridgeTransportError,
} from '@daoyuan/previewer/workshop/client/errors';
import { TavernSnapshotPicker } from '@daoyuan/previewer/workshop/panel/TavernSnapshotPicker';
import { tavernSnapshotMessages } from '@daoyuan/previewer/workshop/panel/tavern-snapshot-messages';
import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from '@daoyuan/previewer/domain/local-snapshot';
import { createLocalPreviewProposalStateV1 } from '@daoyuan/previewer/domain/proposal';
import {
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualStateV1,
} from '@daoyuan/previewer/domain/actual-state';
import {
  decodeWorkshopPreviewWorkerRequest,
  encodeWorkshopPreviewWorkerResponse,
  type WorkshopPreviewWorkerResponse,
  type WorkshopPreviewWorkerViewState,
} from '@daoyuan/previewer/worker/protocol';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/empty-projection';
import { createLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/projection';
import { previewViewStateSchema } from '@daoyuan/previewer/testing/workshop-preview-context';
import { workshopPreviewTextMessage } from './failure-messages';
import { packageInstallMessages } from './package-install-messages';
import type { PackageIntentItem } from './PackageIntentActions';
import {
  DirectoryPackageIntentAction,
  DirectoryPackageIntentStatus,
} from './PackageIntentActions';
import {
  WorkshopPreviewSessionBoundary,
  useWorkshopPreview,
  useWorkshopPreviewClient,
  useWorkshopPreviewPackage,
  useWorkshopPreviewMigration,
  type WorkshopPreviewActions,
  type WorkshopPreviewClient,
  type WorkshopPreviewContextValue,
  type WorkshopPreviewMigrationOutcome,
  type WorkshopPreviewSessionFactory,
} from './WorkshopPreviewSession';
import { WorkshopMigrationHandoffConsumer } from './WorkshopMigrationHandoffConsumer';
import { replaceMessages } from './useReplaceGuard';
import { WorkshopPreviewFailureNotices } from './WorkshopPreviewFailureNotices';
import { getCapturedDirectoryInjection } from '@daoyuan/previewer/workshop/client/directory-injection-status';
import { publishWorkshopMigrationHandoff, type WorkshopMigrationHandoff } from '@daoyuan/previewer/workshop/client/migration-handoff';

const installText = (key: keyof typeof packageInstallMessages.en, parameters?: MessageParameters) => (
  translate(packageInstallMessages, 'en', key, parameters)
);
/**
 * The Tavern apply toast's copy label. Its catalog lives in the panel area, which is no public entry
 * for session code, so the label is spelled out here.
 */
const COPY_FAILURE_DETAILS = diagnosticsMessages.en.copyDiagnostics;
const uiText = (key: keyof typeof uiMessages.en) => translate(uiMessages, 'en', key);

const READY_STATE = previewViewStateSchema.parse({
  analysis: {
    status: 'no-verdict',
    verdict: null,
    reason: 'pending-card-context',
  },
  readOnly: false,
  card: null,
  baseline: 0,
  undoDepth: 0,
  packageIntentDirection: null,
  projection: createEmptyLocalPreviewProjectionV1(),
});

const PACKAGE_NAME = 'Session-owned package';

function packageItem(packageId: string): PackageIntentItem {
  return {
    packageId,
    latestRelease: {
      version: '1.0.0',
      displayName: PACKAGE_NAME,
    },
    recentAvailableVersions: ['1.0.0'],
  };
}

function PackageIntentCard({ item }: Readonly<{
  item: PackageIntentItem;
}>) {
  return (
    <>
      <DirectoryPackageIntentStatus item={item} />
      <DirectoryPackageIntentAction interactive item={item} />
    </>
  );
}

const installButton = () => screen.getByRole('button', { name: installText('install') });
const retryButton = () => screen.queryByRole('button', { name: installText('retry') });
const pinSelect = () => screen.getByLabelText(
  `${installText('pin')} ${PACKAGE_NAME} ${installText('version_246')}`,
);

function removedActualPackageProjection(packageId: string) {
  const actual = deepFreezeLocalPreviewValue<LocalPreviewActualStateV1>({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'exact',
    coreVersion: null,
    closureStatus: 'not-hydrated',
    core: null,
    packages: [{
      kind: 'package',
      id: packageId,
      packageType: 'dlc',
      installationOwnership: 'manual',
      selectedRelease: {
        version: '1.0.0',
        artifactSha256: 'a'.repeat(64),
        availability: 'available',
      },
      observedReleases: [{
        version: '1.0.0',
        artifactSha256: 'a'.repeat(64),
        availability: 'available',
      }],
      entries: [],
      diagnostics: [],
    }],
    diagnostics: [],
  });
  return createLocalPreviewProjectionV1({
    registryIndex: null,
    actual,
    proposalState: createLocalPreviewProposalStateV1(actual),
    closure: null,
    packageContent: new Map(),
    packageIntents: new Map([[packageId, {
      operation: 'remove',
      version: null,
    }]]),
    checking: false,
    readOnly: false,
    tavernInstallationPackageIds: null,
    missingActualReason: 'pending-card-context',
  });
}

type MessageListener = (event: MessageEvent<unknown>) => void;
type ErrorListener = (event: Event) => void;

function createRespondingWorker() {
  const messageListeners = new Set<MessageListener>();
  const errorListeners = new Set<ErrorListener>();
  const messageErrorListeners = new Set<MessageListener>();
  const requests: string[] = [];
  const terminate = vi.fn();

  const worker: WorkshopPreviewWorkerLike = {
    addEventListener(type, listener) {
      if (type === 'message') messageListeners.add(listener as MessageListener);
      else if (type === 'messageerror') {
        messageErrorListeners.add(listener as MessageListener);
      } else {
        errorListeners.add(listener as ErrorListener);
      }
    },
    removeEventListener(type, listener) {
      if (type === 'message') messageListeners.delete(listener as MessageListener);
      else if (type === 'messageerror') {
        messageErrorListeners.delete(listener as MessageListener);
      } else {
        errorListeners.delete(listener as ErrorListener);
      }
    },
    postMessage(message) {
      const request = decodeWorkshopPreviewWorkerRequest(message);
      requests.push(request.kind);
      const response: WorkshopPreviewWorkerResponse = {
        kind: 'state',
        sessionRevision: request.sessionRevision,
        actionId: request.actionId,
        state: READY_STATE,
      };
      queueMicrotask(() => {
        const event = new MessageEvent('message', {
          data: encodeWorkshopPreviewWorkerResponse(response),
        });
        for (const listener of messageListeners) listener(event);
      });
    },
    terminate,
  };

  return { requests, terminate, worker };
}

/** What the Boundary's hooks last returned to their consumer. */
const hooks: {
  preview: WorkshopPreviewContextValue | null;
  client: WorkshopPreviewClient | null;
} = { preview: null, client: null };

beforeEach(() => {
  hooks.preview = null;
  hooks.client = null;
});

/** A consumer of `useWorkshopPreview`, optionally rendering real UI from it. */
function PreviewConsumer({ children }: Readonly<{
  children?: (preview: WorkshopPreviewContextValue) => ReactNode;
}>) {
  const preview = useWorkshopPreview();
  hooks.preview = preview;
  return <>{children?.(preview)}</>;
}

/** A consumer of the stable client alone, which never re-renders on state. */
function ClientConsumer() {
  hooks.client = useWorkshopPreviewClient();
  return null;
}

function preview(): WorkshopPreviewContextValue {
  if (hooks.preview === null) throw new Error('No preview consumer rendered');
  return hooks.preview;
}

/** The failure the page would show: an action's own, else the Registry's. */
function shownError() {
  return preview().actionError ?? preview().registry.error;
}

/** Runs an action the way a click handler would: synchronously inside act, without awaiting it. */
function run(action: (actions: WorkshopPreviewActions) => Promise<unknown>): void {
  act(() => {
    void action(hooks.preview?.actions ?? hooks.client!.actions).catch(() => undefined);
  });
}

/** Awaits a promise inside act so the updates it settles are flushed. */
async function settle<T>(promise: Promise<T>): Promise<T> {
  let value!: T;
  await act(async () => {
    value = await promise;
  });
  return value;
}

type TestPreviewSessionPort = Awaited<
  ReturnType<WorkshopPreviewSessionFactory>
>;

function createTestPreviewSessionPort(
  overrides: Partial<TestPreviewSessionPort> = {},
): TestPreviewSessionPort {
  return {
    getSnapshot: () => READY_STATE,
    getRevision: () => 1,
    hasRegistrySnapshot: () => true,
    subscribe: () => () => undefined,
    connect: () => () => undefined,
    dispose: () => undefined,
    start: async () => READY_STATE,
    importCardFile: async () => READY_STATE,
    importTavernSnapshot: async () => READY_STATE,
    setPackageIntent: async () => READY_STATE,
    setPackageIntents: async () => READY_STATE,
    repair: async () => READY_STATE,
    undo: async () => READY_STATE,
    resetChanges: async () => READY_STATE,
    applyDirectSwitch: async () => READY_STATE,
    applyPackageContent: async () => READY_STATE,
    restoreReplacementTargets: async () => READY_STATE,
    createTavernApplyPlan: async () => {
      throw new Error('unused Tavern apply test seam');
    },
    loadLocalPreviewNodeDetail: async () => {
      throw new Error('unused local detail test seam');
    },
    loadLocalPreviewEntryContent: async () => {
      throw new Error('unused local entry detail test seam');
    },
    loadLocalPreviewReplacementBody: async () => {
      throw new Error('unused local entry detail test seam');
    },
    loadLocalPreviewRestoreChanges: async () => {
      throw new Error('unused local entry detail test seam');
    },
    ...overrides,
  };
}

/** A session port whose state the test changes and announces. */
function createObservableSessionPort(overrides: Partial<TestPreviewSessionPort> = {}) {
  let state = READY_STATE;
  let revision = 1;
  const listeners = new Set<() => void>();
  const port = createTestPreviewSessionPort({
    getSnapshot: () => state,
    getRevision: () => revision,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ...overrides,
  });
  return {
    port,
    async publish(next: WorkshopPreviewWorkerViewState = state) {
      state = next;
      revision += 1;
      await act(async () => {
        for (const listener of listeners) listener();
      });
    },
  };
}

function boundary(
  createSession: WorkshopPreviewSessionFactory,
  children: ReactNode = <PreviewConsumer />,
  authorization: ComponentProps<typeof WorkshopPreviewSessionBoundary>['artifactAuthorization'] = artifactAuthorization(),
) {
  return (
    <clock.Provider>
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
        artifactAuthorization={authorization}
        createSession={createSession}
      >
        {children}
      </WorkshopPreviewSessionBoundary>
    </clock.Provider>
  );
}

/** The Tavern feedback the picker shows once an operation failed. */
function TavernFailureFeedback() {
  return (
    <PreviewConsumer>
      {(current) => current.tavern.operation.status === 'failed' ? (
        <TavernSnapshotPicker preview={current}>{() => null}</TavernSnapshotPicker>
      ) : null}
    </PreviewConsumer>
  );
}

function renderTavernPreview(
  session: Partial<TestPreviewSessionPort> = {},
  authorization: ComponentProps<typeof WorkshopPreviewSessionBoundary>['artifactAuthorization'] = artifactAuthorization(),
) {
  return renderWithNotices(boundary(
    () => createTestPreviewSessionPort(session),
    <TavernFailureFeedback />,
    authorization,
  ));
}

const artifactAuthorization = () => ({
  require: vi.fn(async () => true),
  fetchCapability: vi.fn(async () => new Response(null)),
});

type ApplyOutcome = 'capture-failed' | 'prepare-failed' | 'apply-failed' | 'applied' | 'rejected';

/** Reads Tavern, prepares the apply and applies it, as the save flow does. */
function startApplyFlow(): Promise<ApplyOutcome> {
  const { actions } = preview();
  let outcome!: Promise<ApplyOutcome>;
  act(() => {
    outcome = (async () => {
      try {
        if (!await actions.captureTavernSnapshot()) return 'capture-failed';
        const prepared = await actions.prepareTavernApply();
        if (!prepared) return 'prepare-failed';
        return await actions.applyTavernPrepared(prepared.previewId) ? 'applied' : 'apply-failed';
      } catch {
        return 'rejected';
      }
    })();
  });
  return outcome;
}

function tavernApplyPlan() {
  return tavernApplyResponseFor({ requestId: 'request-test', sessionRevision: 1, snapshotId: 'snapshot-test' });
}

function tavernApplyDraft() {
  return {
    workerResponse: tavernApplyPlan(),
    copyRegistrySnapshot: () => ({
      descriptorBytes: new Uint8Array([8, 9]),
      indexBytes: new Uint8Array([10, 11]),
    }),
  };
}

function deferred<T>(): Readonly<{ promise: Promise<T>; resolve(value: T): void; reject(error: unknown): void }> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function tavernArtifactApplyDraft(releaseCount = 2, artifactBytes = 1) {
  const releases = Array.from({ length: releaseCount }, (_, index) => ({
    packageId: `mod:publisher.example-${index}`,
    version: '1.0.0',
    artifact: {
      sha256: String(index).padStart(2, '0').repeat(32),
      byteLength: artifactBytes,
      mediaType: 'application/vnd.daoyuan.dymod+zip' as const,
    },
    releaseDocumentSha256: String(index + 40).padStart(2, '0').repeat(32),
  }));
  return {
    workerResponse: {
      ...tavernApplyPlan(),
      plan: {
        ...tavernApplyPlan().plan,
        evidence: releases,
        target: {
          ...tavernApplyPlan().plan.target,
          packages: releases.map((release, index) => ({
            release: {
              packageId: release.packageId,
              version: release.version,
              artifactSha256: release.artifact.sha256,
              releaseDocumentSha256: release.releaseDocumentSha256,
            },
            installationOwnership: 'automatic' as const,
            contentVersion: 1 as const,
            entries: [{
              entryId: `entry-${index}`,
              kind: 'regex' as const,
              enabled: true,
              body: { mode: 'restore-signed' as const },
            }],
          })),
        },
      },
      releaseDocuments: releases.map((release, index) => ({
        release,
        bytes: new Uint8Array([index + 1]),
      })),
    },
    copyRegistrySnapshot: () => ({
      descriptorBytes: new Uint8Array([8, 9]),
      indexBytes: new Uint8Array([10, 11]),
    }),
  };
}

const finalReadback = () => ({
  sourceSnapshotId: 'snapshot-test',
  snapshotId: 'snapshot-final',
  snapshotBytes: tavernBridge.finalSnapshotBytes,
  partial: false as const,
});

type CapturedSnapshot = Awaited<ReturnType<WorkshopTavernBridgeClient['captureSnapshot']>>;
type TavernApplyResult = Awaited<ReturnType<typeof tavernBridge.client.applyPrepared>>;

function resetTavernBridgeTestClient(): void {
  tavernBridge.resetState();
  tavernBridge.client.getSnapshot.mockImplementation(tavernBridge.getState);
  tavernBridge.client.connect.mockImplementation(() => () => undefined);
  tavernBridge.client.subscribe.mockImplementation(tavernBridge.subscribe);
  tavernBridge.client.captureSnapshot.mockResolvedValue({
    snapshotId: 'snapshot-test',
    snapshotBytes: new Uint8Array([1]),
  });
  tavernBridge.client.prepareApply.mockImplementation(async (plan) => ({
    snapshotId: plan.snapshotId,
    previewId: 'preview-test',
    planHash: 'a'.repeat(64),
  }));
  tavernBridge.client.applyPrepared.mockResolvedValue(finalReadback());
  tavernBridge.client.cancelPrepared.mockResolvedValue(undefined);
}

const tavernReportContext = expect.objectContaining({ subsystem: 'session', operation: expect.stringMatching(/^tavern_/u) });

describe('Workshop preview session lifecycle', () => {
  function workerBackedSession(actionId: string) {
    const fakeWorker = createRespondingWorker();
    const registryLoad = vi.fn(async () => ({
      descriptorBytes: new Uint8Array([1]),
      indexBytes: new Uint8Array([2]),
    }));
    const workerFactory = vi.fn(() => fakeWorker.worker);
    const createSession = vi.fn(async () => new WorkshopPreviewSession({
      workerFactory,
      registryBytes: { loadForWorker: registryLoad },
      registryResources: { fetchReleaseDocuments: async () => [] },
      lifecycleTarget: null,
      createActionId: () => actionId,
    }));
    return { fakeWorker, registryLoad, workerFactory, createSession };
  }

  it('creates no session, Worker or Registry load until the first start', () => {
    const { fakeWorker, registryLoad, workerFactory, createSession } = workerBackedSession('provider_bootstrap');
    renderWithNotices(<StrictMode>{boundary(createSession)}</StrictMode>);

    expect(preview().state.analysis.reason).toBe('initializing');
    expect(createSession).not.toHaveBeenCalled();
    expect(workerFactory).not.toHaveBeenCalled();
    expect(registryLoad).not.toHaveBeenCalled();
    expect(fakeWorker.requests).toEqual([]);
  });

  it('bootstraps one Worker under StrictMode replay on start', async () => {
    const { fakeWorker, registryLoad, workerFactory, createSession } = workerBackedSession('provider_bootstrap');
    renderWithNotices(<StrictMode>{boundary(createSession)}</StrictMode>);

    run((actions) => actions.start());
    await waitFor(() => expect(preview().state.analysis.reason).toBe('pending-card-context'));
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(workerFactory).toHaveBeenCalledTimes(1);
    expect(registryLoad).toHaveBeenCalledTimes(1);
    expect(fakeWorker.requests).toEqual(['bootstrap-registry']);
    expect(fakeWorker.terminate).not.toHaveBeenCalled();
  });

  it('keeps the session across child navigation and ends it on unmount', async () => {
    const { fakeWorker, createSession } = workerBackedSession('provider_bootstrap');
    const view = renderWithNotices(<StrictMode>{boundary(createSession, <PreviewConsumer key="directory" />)}</StrictMode>);
    run((actions) => actions.start());
    await waitFor(() => expect(preview().state.analysis.reason).toBe('pending-card-context'));

    hooks.preview = null;
    view.rerender(<StrictMode>{boundary(createSession, <PreviewConsumer key="package" />)}</StrictMode>);
    expect(preview().state.analysis.reason).toBe('pending-card-context');
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(fakeWorker.terminate).not.toHaveBeenCalled();

    view.unmount();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fakeWorker.terminate).toHaveBeenCalledTimes(1);
  });

  it('coalesces concurrent first starts behind one lazy session', async () => {
    const { fakeWorker, registryLoad, workerFactory, createSession } = workerBackedSession('coalesced_bootstrap');
    renderWithNotices(boundary(createSession));

    run((actions) => actions.start());
    run((actions) => actions.start());

    await waitFor(() => expect(preview().state.analysis.reason).toBe('pending-card-context'));
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(workerFactory).toHaveBeenCalledTimes(1);
    expect(registryLoad).toHaveBeenCalledTimes(1);
    expect(fakeWorker.requests).toEqual(['bootstrap-registry']);
  });

  it('exposes an accepted Registry without public snapshot payloads', async () => {
    const { createSession } = workerBackedSession('provider_registry');
    renderWithNotices(boundary(createSession));

    run((actions) => actions.start());
    await waitFor(() => expect(preview().registry).toEqual({ status: 'available', error: null }));
  });

  it('clears a rejected lazy loader so the next intent can retry', async () => {
    const setPackageIntent = vi.fn(async () => READY_STATE);
    const dispose = vi.fn();
    const createSession = vi.fn<WorkshopPreviewSessionFactory>()
      .mockRejectedValueOnce(new Error('chunk unavailable'))
      .mockResolvedValue(createTestPreviewSessionPort({ dispose, setPackageIntent }));
    renderWithNotices(boundary(createSession));
    const addPackage = (actions: WorkshopPreviewActions) => actions.setPackageIntent('dlc:daoyuan.lazy', { operation: 'add-unlocked' });

    run(addPackage);
    await waitFor(() => expect(preview().actionError).toMatchObject({
      code: 'check-incomplete',
      message: workshopPreviewTextMessage('checkIncomplete'),
    }));
    run(addPackage);

    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledTimes(1));
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(dispose).not.toHaveBeenCalled();
  });

  it('disposes a session that resolves after its boundary unmounts', async () => {
    const session = deferred<TestPreviewSessionPort>();
    const dispose = vi.fn();
    const subscribe = vi.fn(() => () => undefined);
    const connect = vi.fn(() => () => undefined);
    const view = renderWithNotices(boundary(() => session.promise));
    run((actions) => actions.setPackageIntent('dlc:daoyuan.lazy', { operation: 'add-unlocked' }));
    await act(async () => {
      await Promise.resolve();
    });

    view.unmount();
    await act(async () => {
      session.resolve(createTestPreviewSessionPort({ subscribe, connect, dispose }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(subscribe).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it('drops late session notifications after unmount during start', async () => {
    const started = deferred<typeof READY_STATE>();
    const listeners = new Set<() => void>();
    const disconnect = vi.fn();
    const dispose = vi.fn();
    const start = vi.fn(() => started.promise);
    const session = createTestPreviewSessionPort({
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      connect: () => disconnect,
      dispose,
      start,
    });
    const view = renderWithNotices(boundary(() => session));
    run((actions) => actions.start());
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    view.unmount();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(listeners.size).toBe(0);
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(dispose).toHaveBeenCalledTimes(1);

    await act(async () => {
      started.resolve(READY_STATE);
      for (const listener of listeners) listener();
      await Promise.resolve();
    });
    expect(listeners.size).toBe(0);
  });

  it('reports one water level per session when a check nears the closure budget', async () => {
    const session = createObservableSessionPort();
    const createSession = vi.fn<WorkshopPreviewSessionFactory>(() => session.port);
    renderWithNotices(boundary(createSession, <ClientConsumer />));
    run((actions) => actions.start());
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));
    observability.reportWorkshopClientWatermark.mockClear();

    const withClosure = (releases: number, entries: number) => previewViewStateSchema.parse({
      ...READY_STATE,
      projection: {
        ...createEmptyLocalPreviewProjectionV1(),
        closure: { releases, entries, releaseDocumentBytes: 1 },
      },
    });
    await session.publish(withClosure(600, 9_000));
    expect(observability.reportWorkshopClientWatermark).toHaveBeenCalledTimes(1);
    expect(observability.reportWorkshopClientWatermark).toHaveBeenCalledWith({
      operation: 'local_preview_check',
      counters: { releases: 600, entries: 9_000, releaseDocumentBytes: 1 },
    });

    // The same water level never reports twice in one session.
    await session.publish();
    // A projection below the ratio stays silent.
    await session.publish(withClosure(1, 1));
    expect(observability.reportWorkshopClientWatermark).toHaveBeenCalledTimes(1);
  });

  it('retains removed actual state without changing another package selection', async () => {
    const session = createObservableSessionPort();
    const createSession = vi.fn<WorkshopPreviewSessionFactory>(() => session.port);
    const selections = new Map<string, ReturnType<typeof useWorkshopPreviewPackage>['selection']>();
    function Directory() {
      const { installedPackageIds, isPackageUpdatable } = usePackageInstallationState();
      return (
        <output aria-label="Installed packages">
          {[...installedPackageIds].map(id => isPackageUpdatable(id, '2.0.0') ? `${id} update` : id).join(',')}
        </output>
      );
    }
    function PackageSelectionConsumer({ packageId }: Readonly<{ packageId: string }>) {
      selections.set(packageId, useWorkshopPreviewPackage(packageId).selection);
      return null;
    }
    renderWithNotices(boundary(createSession, <>
      <ClientConsumer />
      <Directory />
      <PackageSelectionConsumer packageId="dlc:daoyuan.a" />
      <PackageSelectionConsumer packageId="dlc:daoyuan.b" />
    </>));
    run((actions) => actions.start());
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));

    await session.publish(previewViewStateSchema.parse({
      ...READY_STATE,
      projection: removedActualPackageProjection('dlc:daoyuan.a'),
    }));

    expect(selections.get('dlc:daoyuan.a')).toMatchObject({
      actualVersion: '1.0.0', actual: true, proposed: false, intent: { operation: 'remove' },
    });
    expect(selections.get('dlc:daoyuan.b')).toMatchObject({
      actualVersion: null, actual: false, proposed: false, intent: null,
    });
    // A pending removal is still installed, but cannot be updated from the directory.
    const directory = screen.getByLabelText('Installed packages');
    expect(directory.textContent).toBe('dlc:daoyuan.a');
    await session.publish(READY_STATE);
    expect(directory.textContent).toBe('');
  });

  it('reports repair outcome from the session undo depth change', async () => {
    let currentState = READY_STATE;
    let pendingChange = true;
    const listeners = new Set<() => void>();
    renderWithNotices(boundary(() => createTestPreviewSessionPort({
      getSnapshot: () => currentState,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      repair: async () => {
        if (pendingChange) {
          pendingChange = false;
          currentState = { ...READY_STATE, undoDepth: 1 };
        }
        for (const listener of listeners) listener();
        return currentState;
      },
    })));

    expect(await settle(preview().actions.repair())).toBe('applied');
    expect(await settle(preview().actions.repair())).toBe('unchanged');
  });

  it('routes reset through one session action', async () => {
    const resetChanges = vi.fn(async () => READY_STATE);
    renderWithNotices(boundary(() => createTestPreviewSessionPort({ resetChanges }), <ClientConsumer />));

    run((actions) => actions.resetChanges());

    await waitFor(() => expect(resetChanges).toHaveBeenCalledOnce());
  });

  it('routes an Entry Group batch through one direct switch action', async () => {
    const applyDirectSwitch = vi.fn(async () => READY_STATE);
    renderWithNotices(boundary(() => createTestPreviewSessionPort({ applyDirectSwitch }), <ClientConsumer />));
    const action = { kind: 'apply-entry-group', groupId: 'daoyuan.xuantian', action: 'disable-all' } as const;

    run((actions) => actions.applyDirectSwitch(action));

    await waitFor(() => expect(applyDirectSwitch).toHaveBeenCalledOnce());
    expect(applyDirectSwitch).toHaveBeenCalledWith(action);
  });

  it('routes replacement restores through one session action', async () => {
    const restoreReplacementTargets = vi.fn(async () => READY_STATE);
    renderWithNotices(boundary(() => createTestPreviewSessionPort({ restoreReplacementTargets }), <ClientConsumer />));
    const targets = [{ packageId: 'daoyuan.core', entryId: 'daoyuan.regex.玄天界低阶随机npc注入' }];

    run((actions) => actions.restoreReplacementTargets(targets));

    await waitFor(() => expect(restoreReplacementTargets).toHaveBeenCalledOnce());
    expect(restoreReplacementTargets).toHaveBeenCalledWith(targets);
  });
});

describe('Workshop preview package commands', () => {
  const selectionInvalid = () => new WorkshopPreviewWorkerActionError({
    category: 'action',
    code: 'PACKAGE_SELECTION_INVALID',
    stage: null,
  });

  function renderPackageCard(item: PackageIntentItem, session: Partial<TestPreviewSessionPort> = {}) {
    return renderWithNotices(boundary(
      () => createTestPreviewSessionPort(session),
      <PackageIntentCard item={item} />,
    ));
  }

  it('starts the same package idle after a failed Boundary is replaced', async () => {
    const item = packageItem('dlc:daoyuan.session_failed');
    const failedView = renderPackageCard(item, {
      setPackageIntent: async () => {
        throw selectionInvalid();
      },
    });
    fireEvent.click(installButton());
    await waitFor(() => expect(retryButton()).toBeInTheDocument());
    failedView.unmount();

    renderPackageCard(item);

    expect(installButton()).toBeEnabled();
    expect(retryButton()).not.toBeInTheDocument();
  });

  it('does not let an old pending package command poison a new Boundary', async () => {
    const item = packageItem('dlc:daoyuan.session_pending');
    const pendingIntent = deferred<WorkshopPreviewWorkerViewState>();
    const pendingView = renderPackageCard(item, { setPackageIntent: () => pendingIntent.promise });
    fireEvent.click(installButton());
    await waitFor(() => expect(installButton()).toHaveAttribute('aria-busy', 'true'));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    pendingView.unmount();

    renderPackageCard(item);
    expect(installButton()).toBeEnabled();

    await act(async () => {
      pendingIntent.reject(new Error('old package intent rejected'));
    });
    expect(retryButton()).not.toBeInTheDocument();
    expect(installButton()).toBeEnabled();
  });

  it('keeps separated package consumers synchronized while a command is pending', async () => {
    const item = packageItem('dlc:daoyuan.session_pending_sync');
    const pendingIntent = deferred<WorkshopPreviewWorkerViewState>();
    renderPackageCard(item, { setPackageIntent: () => pendingIntent.promise });

    const install = installButton();
    fireEvent.click(install);

    await waitFor(() => expect(install).toHaveAttribute('aria-busy', 'true'));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('group', {
      name: installText('value_installation_plan', { value1: PACKAGE_NAME }),
    })).toHaveAttribute('aria-busy', 'true');
    expect(install).toBeDisabled();
    expect(install).toHaveAccessibleDescription(installText('updating_installation_plan'));
    expect(pinSelect()).toBeDisabled();

    await act(async () => pendingIntent.resolve(READY_STATE));
    expect(install).toHaveAttribute('aria-busy', 'false');
    expect(install).toBeEnabled();
  });

  it('retries a failed package command with the same intent', async () => {
    const item = packageItem('dlc:daoyuan.session_retry');
    const setPackageIntent = vi.fn()
      .mockRejectedValueOnce(selectionInvalid())
      .mockResolvedValueOnce(READY_STATE);
    renderPackageCard(item, { setPackageIntent });

    fireEvent.click(installButton());
    await waitFor(() => expect(retryButton()).toBeInTheDocument());
    fireEvent.click(retryButton()!);

    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledTimes(2));
    expect(setPackageIntent).toHaveBeenNthCalledWith(1, item.packageId, { operation: 'add-unlocked' });
    expect(setPackageIntent).toHaveBeenNthCalledWith(2, item.packageId, { operation: 'add-unlocked' });
    await waitFor(() => expect(retryButton()).not.toBeInTheDocument());
  });

  it('retains a failed pin choice and resets it after retry succeeds', async () => {
    const item = packageItem('dlc:daoyuan.session_pin_retry');
    const setPackageIntent = vi.fn()
      .mockRejectedValueOnce(selectionInvalid())
      .mockResolvedValueOnce(READY_STATE);
    renderPackageCard(item, { setPackageIntent });

    fireEvent.change(pinSelect(), { target: { value: '1.0.0' } });
    await waitFor(() => expect(retryButton()).toBeInTheDocument());
    expect(pinSelect()).toHaveValue('1.0.0');

    fireEvent.click(retryButton()!);
    await waitFor(() => expect(pinSelect()).toHaveValue(''));
  });

  describe('across a replacement card', () => {
    const replacementCard = { size: 1, arrayBuffer: async () => Uint8Array.of(1).buffer };
    const acceptedReplacement = { ...READY_STATE, baseline: READY_STATE.baseline + 1 };

    function renderReplaceableCard(item: PackageIntentItem, overrides: Partial<TestPreviewSessionPort>) {
      const session = createObservableSessionPort(overrides);
      renderWithNotices(boundary(() => session.port, <>
        <PreviewConsumer />
        <PackageIntentCard item={item} />
      </>));
      return session;
    }

    it('stops offering a failed command once the Worker accepts the replacement', async () => {
      const item = packageItem('dlc:daoyuan.session_replaced_retry');
      const setPackageIntent = vi.fn(async () => {
        throw selectionInvalid();
      });
      const session = renderReplaceableCard(item, {
        setPackageIntent,
        importCardFile: async () => {
          await session.publish(acceptedReplacement);
          return acceptedReplacement;
        },
      });
      fireEvent.change(pinSelect(), { target: { value: '1.0.0' } });
      await waitFor(() => expect(retryButton()).toBeInTheDocument());

      run((actions) => actions.importCardFile(replacementCard));

      await waitFor(() => expect(retryButton()).not.toBeInTheDocument());
      expect(pinSelect()).toHaveValue('');
      expect(setPackageIntent).toHaveBeenCalledOnce();
    });

    it('keeps a failed command retryable when the replacement is not accepted', async () => {
      const item = packageItem('dlc:daoyuan.session_aborted_replacement');
      const setPackageIntent = vi.fn()
        .mockRejectedValueOnce(selectionInvalid())
        .mockResolvedValueOnce(READY_STATE);
      const session = renderReplaceableCard(item, {
        setPackageIntent,
        importCardFile: async () => {
          // The Worker restores the original card, so its baseline stays.
          await session.publish({
            ...READY_STATE,
            analysis: { status: 'no-verdict', verdict: null, reason: 'check-incomplete' },
          });
          throw new WorkshopPreviewWorkerActionError({ category: 'input', code: 'CARD_INVALID', stage: null });
        },
      });
      fireEvent.click(installButton());
      await waitFor(() => expect(retryButton()).toBeInTheDocument());
      run((actions) => actions.importCardFile(replacementCard));
      await waitFor(() => expect(shownError()).toMatchObject({ code: 'card-invalid' }));

      fireEvent.click(retryButton()!);

      await waitFor(() => expect(setPackageIntent).toHaveBeenCalledTimes(2));
      expect(setPackageIntent).toHaveBeenLastCalledWith(item.packageId, { operation: 'add-unlocked' });
    });

    it('does not offer a command that fails after a Tavern read replaced its card', async () => {
      const item = packageItem('dlc:daoyuan.session_replaced_in_flight');
      const pendingIntent = deferred<WorkshopPreviewWorkerViewState>();
      const session = renderReplaceableCard(item, { setPackageIntent: () => pendingIntent.promise });
      fireEvent.click(installButton());
      await waitFor(() => expect(installButton()).toHaveAttribute('aria-busy', 'true'));

      await session.publish(acceptedReplacement);
      await act(async () => {
        pendingIntent.reject(selectionInvalid());
      });

      expect(retryButton()).not.toBeInTheDocument();
      expect(installButton()).toBeEnabled();
    });
  });

  it('resets a failed pin choice after a different intent succeeds', async () => {
    const item = packageItem('dlc:daoyuan.session_pin_alternate');
    const setPackageIntent = vi.fn()
      .mockRejectedValueOnce(selectionInvalid())
      .mockResolvedValueOnce(READY_STATE);
    renderPackageCard(item, { setPackageIntent });

    fireEvent.change(pinSelect(), { target: { value: '1.0.0' } });
    await waitFor(() => expect(retryButton()).toBeInTheDocument());
    fireEvent.click(installButton());

    await waitFor(() => expect(pinSelect()).toHaveValue(''));
    expect(setPackageIntent).toHaveBeenLastCalledWith(item.packageId, { operation: 'add-unlocked' });
  });
});

describe('Workshop preview failures', () => {
  it('maps unknown asynchronous details to one privacy-safe Registry error', async () => {
    const privateDetail = 'signed-url-and-private-card-text-must-not-leak';
    const fakeWorker = createRespondingWorker();
    const createSession = () => new WorkshopPreviewSession({
      workerFactory: () => fakeWorker.worker,
      registryBytes: {
        loadForWorker: async () => {
          throw new Error(privateDetail);
        },
      },
      registryResources: { fetchReleaseDocuments: async () => [] },
      lifecycleTarget: null,
    });
    renderWithNotices(boundary(createSession));

    run((actions) => actions.start());
    await waitFor(() => expect(shownError()).not.toBeNull());
    expect(shownError()).toMatchObject({
      code: 'registry-unavailable',
      stage: 'registry-load',
      retryable: true,
    });
    expect(shownError()?.message).toEqual({ kind: 'registry', reason: 'UNKNOWN' });
    expect(JSON.stringify(shownError())).not.toContain(privateDetail);
  });

  it.each([
    ['session-module-load', 'SESSION_MODULE_LOAD_FAILED', 'check-incomplete', 'checkIncomplete'],
    ['session-create', 'SESSION_CREATE_FAILED', 'check-incomplete', 'checkIncomplete'],
    ['worker-construction', 'WORKER_CONSTRUCTION_FAILED', 'check-engine-unavailable', 'checkEngineUnavailable'],
    ['worker-load', 'WORKER_LOAD_FAILED', 'check-engine-unavailable', 'checkEngineUnavailable'],
    ['worker-communication', 'WORKER_COMMUNICATION_FAILED', 'check-engine-failed', 'checkEngineFailed'],
    ['registry-load', 'REGISTRY_LOAD_FAILED', 'registry-unavailable', null],
    ['worker-bootstrap', 'WORKER_BOOTSTRAP_FAILED', 'check-incomplete', 'checkIncomplete'],
  ] as const)(
    'presents and reports safe %s diagnostics',
    async (stage, code, uiCode, messageKey) => {
      const cause = new SyntaxError('Registry transfer could not be decoded');
      const failure = new WorkshopPreviewBootstrapError(stage, { cause });
      renderWithNotices(boundary(() => {
        throw failure;
      }));

      run((actions) => actions.start());
      await waitFor(() => expect(shownError()).toMatchObject({ code: uiCode, stage, retryable: true }));
      expect(shownError()?.message).toEqual(
        messageKey === null ? { kind: 'registry', reason: null } : workshopPreviewTextMessage(messageKey),
      );
      expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(
        failure,
        expect.objectContaining({
          subsystem: stage === 'registry-load' ? 'registry' : 'session',
          operation: 'local_preview_start',
          retryable: true,
          errorProjection: expect.objectContaining({
            code,
            phase: stage,
          }),
        }),
        expect.objectContaining({ capture: failure }),
      );
      expect(failure.cause).toBe(cause);
    },
  );

  it('reports a failed resolver repair with its safe engine stage', async () => {
    renderWithNotices(boundary(() => createTestPreviewSessionPort({
      repair: async () => {
        throw new WorkshopPreviewWorkerActionError({
          category: 'resolver',
          code: 'RESOLVER_FAILED',
          stage: 'wasm-initialization',
        });
      },
    })));

    expect(await settle(preview().actions.repair())).toBe('failed');
    expect(preview().actionError?.message).toEqual(workshopPreviewTextMessage('checkEngineUnavailable'));
    expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(
      expect.any(WorkshopPreviewWorkerActionError),
      expect.objectContaining({
        operation: 'local_preview_repair',
        errorProjection: expect.objectContaining({
          code: 'RESOLVER_FAILED',
          classification: 'resolver',
          phase: 'wasm-initialization',
        }),
      }),
      expect.objectContaining({
        capture: expect.any(WorkshopPreviewWorkerActionError),
      }),
    );
  });
});

describe('Workshop preview Registry availability', () => {
  const integrityFailure = () => new WorkshopPreviewBootstrapError('registry-load', {
    workerFailure: {
      category: 'registry',
      code: 'REGISTRY_INVALID',
      stage: null,
    },
    registryFailureReason: 'INDEX_INTEGRITY_INVALID',
  });
  const integrityMessage = { kind: 'registry', reason: 'INDEX_INTEGRITY_INVALID' } as const;
  const importGenericCard = (actions: WorkshopPreviewActions) => actions.importCardFile({
    size: 1,
    arrayBuffer: async () => Uint8Array.of(1).buffer,
  });

  function renderUnavailableRegistry(overrides: Partial<TestPreviewSessionPort> = {}) {
    const importCardFile = vi.fn(async () => READY_STATE);
    const session = createTestPreviewSessionPort({
      start: async () => {
        throw integrityFailure();
      },
      importCardFile,
      setPackageIntent: async () => {
        throw new WorkshopPreviewWorkerActionError({
          category: 'resolver',
          code: 'RESOLVER_FAILED',
          stage: 'worker-runtime',
        });
      },
      hasRegistrySnapshot: () => false,
      ...overrides,
    });
    renderWithNotices(boundary(() => session));
    return { importCardFile };
  }

  it('reports an unavailable Registry with its code and reason', async () => {
    renderUnavailableRegistry();

    run((actions) => actions.start());
    await waitFor(() => expect(preview().registry.status).toBe('unavailable'));
    expect(preview().registry.error?.message).toEqual(integrityMessage);
    expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(
      expect.any(WorkshopPreviewBootstrapError),
      expect.objectContaining({
        subsystem: 'registry',
        errorProjection: expect.objectContaining({
          code: 'REGISTRY_INVALID',
          reason: 'INDEX_INTEGRITY_INVALID',
        }),
      }),
      expect.objectContaining({
        capture: expect.any(WorkshopPreviewBootstrapError),
      }),
    );
  });

  it('keeps an action failure apart from Registry unavailability', async () => {
    renderUnavailableRegistry();
    run((actions) => actions.start());
    await waitFor(() => expect(preview().registry.status).toBe('unavailable'));

    run((actions) => actions.setPackageIntent('dlc:daoyuan.failure', { operation: 'add-unlocked' }));
    await waitFor(() => expect(preview().actionError).not.toBeNull());
    expect(preview().actionError?.message).toEqual(workshopPreviewTextMessage('checkEngineFailed'));
    expect(preview().registry.error?.message).toEqual(integrityMessage);
  });

  it('keeps Registry unavailability after a successful generic card import', async () => {
    const { importCardFile } = renderUnavailableRegistry();
    run((actions) => actions.start());
    await waitFor(() => expect(preview().registry.status).toBe('unavailable'));
    run((actions) => actions.setPackageIntent('dlc:daoyuan.failure', { operation: 'add-unlocked' }));
    await waitFor(() => expect(preview().actionError).not.toBeNull());

    run(importGenericCard);
    await waitFor(() => expect(importCardFile).toHaveBeenCalledOnce());
    await waitFor(() => expect(preview().actionError).toBeNull());
    expect(preview().registry).toMatchObject({ status: 'unavailable', error: { message: integrityMessage } });
  });

  it('keeps a late Registry failure after a newer action succeeds', async () => {
    const started = deferred<typeof READY_STATE>();
    const start = vi.fn(() => started.promise);
    const { importCardFile } = renderUnavailableRegistry({ start, setPackageIntent: async () => READY_STATE });

    run((actions) => actions.start());
    await waitFor(() => expect(start).toHaveBeenCalledOnce());
    run(importGenericCard);
    await waitFor(() => expect(importCardFile).toHaveBeenCalledOnce());

    await act(async () => {
      started.reject(new WorkshopPreviewBootstrapError('registry-load', {
        registryFailureReason: 'INDEX_INTEGRITY_INVALID',
      }));
    });

    await waitFor(() => expect(preview().registry.status).toBe('unavailable'));
    expect(preview().registry.error?.message).toEqual(integrityMessage);
    expect(preview().actionError).toBeNull();
  });

  it('clears Registry unavailability only after an accepted retry', async () => {
    let accepted = false;
    let attempts = 0;
    const listeners = new Set<() => void>();
    renderWithNotices(boundary(() => createTestPreviewSessionPort({
      hasRegistrySnapshot: () => accepted,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      start: async () => {
        attempts += 1;
        if (attempts === 1) throw integrityFailure();
        accepted = true;
        for (const listener of listeners) listener();
        return READY_STATE;
      },
    })));

    run((actions) => actions.start());
    await waitFor(() => expect(preview().registry.status).toBe('unavailable'));

    run((actions) => actions.start());
    await waitFor(() => expect(preview().registry).toEqual({ status: 'available', error: null }));
    expect(preview().actionError).toBeNull();
  });
});

describe('Workshop preview Tavern operations', () => {
  beforeEach(() => resetTavernBridgeTestClient());

  it('imports the verified Tavern readback as the next baseline after apply', async () => {
    const importTavernSnapshot = vi.fn(async () => READY_STATE);
    const historicalDocuments = [{ packageId: 'mod:publisher.history', version: '1.0.0', bytes: new Uint8Array([12, 13]) }];
    const draft = tavernApplyDraft();
    renderTavernPreview({
      createTavernApplyPlan: async () => ({ ...draft, workerResponse: { ...draft.workerResponse, historicalDocuments } }),
      importTavernSnapshot,
    });

    expect(await settle(startApplyFlow())).toBe('applied');
    expect(tavernBridge.client.prepareApply).toHaveBeenLastCalledWith(
      expect.objectContaining({ snapshotId: 'snapshot-test' }),
      expect.any(Function),
      [],
      historicalDocuments,
      expect.any(Function),
    );
    expect(tavernBridge.client.prepareApply.mock.calls.at(-1)![1]()).toEqual({
      descriptorBytes: new Uint8Array([8, 9]),
      indexBytes: new Uint8Array([10, 11]),
    });
    expect(importTavernSnapshot).toHaveBeenNthCalledWith(2, {
      snapshotId: 'snapshot-final',
      snapshotBytes: tavernBridge.finalSnapshotBytes,
    }, expect.any(Function));
  });

  it('does not let a late capture overwrite newer Preview work', async () => {
    const capture = deferred<CapturedSnapshot>();
    tavernBridge.client.captureSnapshot.mockImplementationOnce(() => capture.promise);
    const importTavernSnapshot = vi.fn(async () => READY_STATE);
    const resetChanges = vi.fn(async () => READY_STATE);
    renderTavernPreview({ importTavernSnapshot, resetChanges });

    run((actions) => actions.captureTavernSnapshot());
    await waitFor(() => expect(tavernBridge.client.captureSnapshot).toHaveBeenCalledOnce());
    run((actions) => actions.resetChanges());
    await waitFor(() => expect(resetChanges).toHaveBeenCalledOnce());
    await act(async () => capture.resolve({
      snapshotId: 'snapshot-late',
      snapshotBytes: new Uint8Array([9]),
    }));

    expect(importTavernSnapshot).not.toHaveBeenCalled();
    expect(preview().tavern).toMatchObject({ snapshotAvailable: false, operation: { status: 'idle' } });
  });

  it('admits only one capture transaction at a time', async () => {
    const capture = deferred<CapturedSnapshot>();
    tavernBridge.client.captureSnapshot.mockImplementationOnce(() => capture.promise);
    renderTavernPreview();

    run((actions) => actions.captureTavernSnapshot());
    run((actions) => actions.captureTavernSnapshot());
    await waitFor(() => expect(preview().tavern.operation.status).toBe('capturing'));
    expect(tavernBridge.client.captureSnapshot).toHaveBeenCalledOnce();

    await act(async () => capture.resolve({
      snapshotId: 'snapshot-test',
      snapshotBytes: new Uint8Array([1]),
    }));
    await waitFor(() => expect(preview().tavern.operation.status).toBe('idle'));
  });

  it('refuses to prepare without a read character and names why in the copied diagnostic', async () => {
    renderTavernPreview();

    run((actions) => actions.prepareTavernApply());

    await waitFor(() => expect(preview().tavern.operation).toMatchObject({
      status: 'failed',
      action: 'prepare',
      diagnostic: { code: 'WORKSHOP_TAVERN_ACTION_OUTDATED', reason: 'snapshot-missing', tavernChange: 'not-modified' },
    }));
    expect(tavernBridge.client.prepareApply).not.toHaveBeenCalled();
  });

  it('keeps prepared and applying operations across child-route remounts', async () => {
    const apply = deferred<TavernApplyResult>();
    tavernBridge.client.applyPrepared.mockImplementationOnce((_previewId, onState) => {
      onState?.({ state: 'mutating' });
      return apply.promise;
    });
    const createSession = () => createTestPreviewSessionPort({
      createTavernApplyPlan: async () => tavernApplyDraft(),
    });
    const view = renderWithNotices(boundary(createSession, <PreviewConsumer key="directory" />));

    run((actions) => actions.captureTavernSnapshot());
    await waitFor(() => expect(preview().tavern.snapshotAvailable).toBe(true));
    run((actions) => actions.prepareTavernApply());
    await waitFor(() => expect(preview().tavern.operation.status).toBe('prepared'));

    hooks.preview = null;
    view.rerender(boundary(createSession, <PreviewConsumer key="package" />));
    const operation = preview().tavern.operation;
    expect(operation.status).toBe('prepared');

    run((actions) => actions.applyTavernPrepared(operation.status === 'prepared' ? operation.preview.previewId : ''));
    await waitFor(() => expect(preview().tavern.operation.status).toBe('applying'));
    hooks.preview = null;
    view.rerender(boundary(createSession, <PreviewConsumer key="details" />));
    expect(preview().tavern.operation.status).toBe('applying');

    await act(async () => apply.resolve(finalReadback()));
    await waitFor(() => expect(preview().tavern.operation.status).toBe('idle'));
  });

  it('keeps a matching verified result authoritative after bridge invalidation', async () => {
    tavernBridge.client.applyPrepared.mockImplementationOnce(async () => {
      tavernBridge.publish({
        status: 'invalidated',
        reason: 'character-changed',
        dismissible: false,
      });
      return finalReadback();
    });
    const importTavernSnapshot = vi.fn(async () => READY_STATE);
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernApplyDraft(),
      importTavernSnapshot,
    });

    expect(await settle(startApplyFlow())).toBe('applied');
    expect(preview().tavern).toMatchObject({ bridge: { status: 'invalidated' }, snapshotAvailable: true });
    expect(importTavernSnapshot).toHaveBeenNthCalledWith(2, {
      snapshotId: 'snapshot-final',
      snapshotBytes: tavernBridge.finalSnapshotBytes,
    }, expect.any(Function));
  });

  it('keeps durable Tavern apply success when the local preview changes in flight', async () => {
    const apply = deferred<TavernApplyResult>();
    tavernBridge.client.applyPrepared.mockImplementationOnce(() => apply.promise);
    let revision = 1;
    const resetChanges = vi.fn(async () => {
      revision += 1;
      return READY_STATE;
    });
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernApplyDraft(),
      getRevision: () => revision,
      importTavernSnapshot: async () => READY_STATE,
      resetChanges,
    });

    const outcome = startApplyFlow();
    await waitFor(() => expect(tavernBridge.client.applyPrepared).toHaveBeenCalledOnce());
    run((actions) => actions.resetChanges());
    await waitFor(() => expect(resetChanges).toHaveBeenCalledOnce());
    expect(preview().tavern.operation.status).toBe('applying');
    await act(async () => apply.resolve(finalReadback()));

    expect(await settle(outcome)).toBe('applied');
    expect(preview().tavern).toMatchObject({
      snapshotAvailable: false,
      operation: { status: 'failed', message: workshopPreviewTextMessage('tavernBaselineRefreshRequired') },
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('asks for a reread when the applied readback cannot be imported', async () => {
    const completion = deferred<unknown>();
    tavernBridge.client.applyPrepared.mockImplementationOnce(async (_preview, _onState, openImportPort) => {
      const port = openImportPort?.();
      if (!port) throw new Error('Expected the import completion port');
      const receiver = structuredClone(port, { transfer: [port] });
      receiver.onmessage = event => {
        completion.resolve(event.data);
        receiver.close();
      };
      return finalReadback();
    });
    const importTavernSnapshot = vi.fn(async ({ snapshotId }: { snapshotId: string }) => {
      if (snapshotId === 'snapshot-final') {
        throw new WorkshopPreviewWorkerActionError({ category: 'internal', code: 'INTERNAL', stage: null });
      }
      return READY_STATE;
    });
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernApplyDraft(),
      importTavernSnapshot,
    });

    expect(await settle(startApplyFlow())).toBe('applied');
    expect(workshopTavernImportSettledCodec.decode(await completion.promise).data.type).toBe('import-settled');
    expect(importTavernSnapshot).toHaveBeenCalledTimes(2);
    expect(preview().tavern).toMatchObject({
      snapshotAvailable: false,
      operation: { status: 'failed', message: workshopPreviewTextMessage('tavernBaselineRefreshRequired') },
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});

describe('Workshop preview Tavern failures', () => {
  beforeEach(() => resetTavernBridgeTestClient());

  function stubClipboard() {
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    return writeText;
  }

  async function copyToastFailureDetails(writeText: ReturnType<typeof stubClipboard>): Promise<string> {
    const toast = within(await screen.findByRole('alertdialog', { hidden: true }));
    fireEvent.click(toast.getByRole('button', { name: COPY_FAILURE_DETAILS, hidden: true }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    return writeText.mock.calls[0]![0];
  }

  it('copies the audited Worker code and stage when automatic snapshot checking fails', async () => {
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    const writeText = stubClipboard();
    try {
      renderTavernPreview({
        importTavernSnapshot: async () => { throw new WorkshopPreviewImportError('automatic-check',
          new WorkshopPreviewWorkerActionError({ category: 'internal', code: 'INTERNAL', stage: null, failureId,
            diagnostic: { stage: 'automatic-check', code: 'LOCAL_PREVIEW_PROJECTION_INVALID' } }),
        ); },
      });
      expect(await settle(startApplyFlow())).toBe('capture-failed');
      const copied = await copyToastFailureDetails(writeText);
      for (const value of [failureId, 'LOCAL_PREVIEW_PROJECTION_INVALID', 'automatic-check', 'capture_tavern_snapshot']) {
        expect(copied).toContain(value);
      }
      expect(copied).not.toContain('check-engine-failed');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('exports the controller field and reason with the same reported action identity', async () => {
    const actionId = 'action_08e060bf570974a0a73559d4b1c946af2b44';
    const writeText = stubClipboard();
    try {
      tavernBridge.client.captureSnapshot.mockRejectedValueOnce(new WorkshopTavernBridgeActionError(
        'host-incompatible', false,
        { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'worldbook-binding-missing' }, actionId,
      ));
      renderTavernPreview();
      run((actions) => actions.captureTavernSnapshot());
      const exported = await copyToastFailureDetails(writeText);
      const failureId = observability.reportWorkshopClientFailure.mock.results.at(-1)?.value;
      for (const value of [failureId, actionId]) {
        expect(exported).toContain(value);
      }
      expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
        actionId, operation: 'tavern_capture_snapshot',
        errorProjection: expect.objectContaining({ phase: 'ownership-scan', field: 'worldbook-bindings', reason: 'worldbook-binding-missing' }),
      }));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('classifies typed transport failures as Tavern failures', async () => {
    renderTavernPreview();
    run((actions) => actions.captureTavernSnapshot());
    await waitFor(() => expect(preview().tavern.snapshotAvailable).toBe(true));
    const timeout = new WorkshopTavernBridgeTransportError('capture', 'timeout');
    tavernBridge.client.captureSnapshot.mockRejectedValueOnce(timeout);

    run((actions) => actions.captureTavernSnapshot());
    await waitFor(() => expect(preview().tavern.operation.status).toBe('failed'));
    // A Tavern failure carries its own error, not a check-engine message.
    expect(preview().tavern.operation).toEqual(expect.objectContaining({ error: timeout }));
    expect(preview().tavern.operation).not.toHaveProperty('message');
    expect(preview().tavern.snapshotAvailable).toBe(false);
    expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(expect.any(Error), tavernReportContext);
  });

  it('retries a failed reread at once, and asks again only after newer work', async () => {
    const edited = (undoDepth: number): WorkshopPreviewWorkerViewState => ({
      ...READY_STATE, card: { status: 'exact', coreVersion: '5.7.1' }, undoDepth, projection: { ...READY_STATE.projection },
    });
    const session = createObservableSessionPort();
    renderWithNotices(boundary(() => session.port, (
      <PreviewConsumer>
        {(current) => <TavernSnapshotPicker preview={current}>{({ action }) => action}</TavernSnapshotPicker>}
      </PreviewConsumer>
    )));
    run((actions) => actions.start());
    await waitFor(() => expect(preview().state.analysis.reason).toBe(READY_STATE.analysis.reason));
    await session.publish(edited(1));
    tavernBridge.client.captureSnapshot.mockReset().mockRejectedValue(new WorkshopTavernBridgeTransportError('capture', 'timeout'));
    const captures = tavernBridge.client.captureSnapshot.mock.calls;
    const read = async (name: string) => {
      const before = captures.length;
      await act(async () => { fireEvent.click(screen.getAllByRole('button', { name })[0]!); });
      await waitFor(() => expect(preview().tavern.operation.status).not.toBe('capturing'));
      return captures.length - before;
    };
    const readAgain = translate(tavernSnapshotMessages, 'en', 'read_again');
    const discard = translate(replaceMessages, 'en', 'confirmTavern');

    expect(await read(readAgain)).toBe(0);
    expect(await read(discard)).toBe(1);
    expect(await read(readAgain)).toBe(1);

    // The card of the failed reread stays editable, and this edit belongs to no read yet.
    await session.publish(edited(2));
    expect(await read(readAgain)).toBe(0);
    expect(await read(discard)).toBe(1);
    expect(await read(readAgain)).toBe(1);
  });

  it('classifies bridge activation failures as transport failures without showing their detail', async () => {
    const privateDetail = 'private bridge activation detail';
    tavernBridge.client.connect.mockImplementationOnce(() => {
      throw new Error(privateDetail);
    });
    renderTavernPreview();

    run((actions) => actions.captureTavernSnapshot());
    await waitFor(() => expect(preview().tavern.operation.status).toBe('failed'));

    expect(preview().tavern.operation).toEqual(expect.objectContaining({
      error: expect.any(WorkshopTavernBridgeTransportError),
    }));
    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).not.toHaveTextContent(privateDetail);
    expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(expect.any(Error), tavernReportContext);
  });

  it('reports a bridge that cannot start once, tells the host and keeps the failure as the bridge state', async () => {
    const postMessage = vi.fn();
    const parent = vi.spyOn(window, 'parent', 'get').mockReturnValue({ postMessage } as unknown as Window);
    onTestFinished(() => parent.mockRestore());
    const failure = new TypeError('Listener registration failed');
    tavernBridge.client.connect.mockImplementationOnce(() => { throw failure; });
    renderTavernPreview();

    await act(async () => {
      await expect(preview().actions.activateTavernBridge()).rejects.toBe(failure);
    });

    expect(preview().tavern.bridge).toMatchObject({
      status: 'failed',
      reason: 'bridge-unavailable',
      failure: { operation: 'bridge_activation', failureId: expect.any(String) },
    });
    expect(observability.reportWorkshopClientFailure).toHaveBeenCalledExactlyOnceWith(
      failure, expect.objectContaining({ operation: 'bridge_activation' }),
    );
    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ data: expect.objectContaining({ type: 'startup-failed', reason: 'bridge-activation-failed' }) }), '*',
    );
  });

  it('stores known Tavern prepare failures for picker projection', async () => {
    const ambiguous = new WorkshopTavernBridgeActionError(
      'ownership-ambiguous',
      false,
      { stage: 'action-input', field: 'plan' },
    );
    tavernBridge.client.prepareApply.mockRejectedValueOnce(ambiguous);
    renderTavernPreview({ createTavernApplyPlan: async () => tavernApplyDraft() });

    expect(await settle(startApplyFlow())).toBe('prepare-failed');
    expect(preview().tavern.operation).toEqual(expect.objectContaining({ status: 'failed', error: ambiguous }));
    expect(preview().actionError).toBeNull();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it.each(['prepare', 'apply'] as const)('keeps a snapshot capacity refusal visible and unreported during %s', async (phase) => {
    const failure = new WorkshopTavernBridgeActionError('verification-failed', false, {
      stage: 'target-materialization', field: 'snapshot', reason: 'size-limit-exceeded',
    });
    const operation = phase === 'prepare' ? tavernBridge.client.prepareApply : tavernBridge.client.applyPrepared;
    operation.mockRejectedValueOnce(failure);
    renderTavernPreview({ createTavernApplyPlan: async () => tavernApplyDraft() });

    expect(await settle(startApplyFlow())).toBe(`${phase}-failed`);
    expect(preview().tavern.operation).toEqual(expect.objectContaining({ status: 'failed', error: failure }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(observability.reportWorkshopClientFailure).not.toHaveBeenCalled();
  });

  it.each([
    ['temporarily-unavailable', 'artifact.unavailable'],
    ['authorization-required', 'artifact.authorizationRequired'],
    ['verification-failed', 'artifact.invalid'],
  ] as const)('shows a dismissible %s artifact failure again after retry', async (reason, messageKey) => {
    privateArtifacts.download.mockReset();
    privateArtifacts.download.mockRejectedValue(new WorkshopPrivateArtifactReadError(reason));
    renderTavernPreview({ createTavernApplyPlan: async () => tavernArtifactApplyDraft() }, artifactAuthorization());

    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect(await settle(startApplyFlow())).toBe('prepare-failed');
      expect(preview().tavern).toMatchObject({
        snapshotAvailable: true,
        operation: { status: 'failed', message: workshopPreviewTextMessage(messageKey) },
      });
      expect(await screen.findAllByRole('alert')).toHaveLength(1);
      fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText(uiText('close')));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    }
    expect(tavernBridge.client.applyPrepared).not.toHaveBeenCalled();
  });

  it('projects local plan validation into the same Tavern feedback', async () => {
    renderTavernPreview({
      createTavernApplyPlan: async () => {
        throw new WorkshopPreviewWorkerActionError({
          category: 'action', code: 'CARD_ANALYSIS_INCOMPLETE', stage: null,
        });
      },
    });

    expect(await settle(startApplyFlow())).toBe('prepare-failed');
    expect(preview().tavern.operation).toMatchObject({
      status: 'failed', message: workshopPreviewTextMessage('checkIncomplete'),
    });
    expect(preview().actionError).toBeNull();
    expect(await screen.findAllByRole('alert')).toHaveLength(1);
    expect(tavernBridge.client.prepareApply).not.toHaveBeenCalled();
  });

  it('stores known Tavern apply failures and invalidates the source baseline', async () => {
    const partial = new WorkshopTavernBridgeActionError(
      'partial-apply',
      true,
      { stage: 'apply-write', field: 'worldbook-bindings' },
    );
    tavernBridge.client.applyPrepared.mockRejectedValueOnce(partial);
    const importTavernSnapshot = vi.fn(async () => READY_STATE);
    renderTavernPreview({ createTavernApplyPlan: async () => tavernApplyDraft(), importTavernSnapshot });

    expect(await settle(startApplyFlow())).toBe('apply-failed');
    expect(importTavernSnapshot).toHaveBeenCalledOnce();
    expect(preview().tavern).toMatchObject({ snapshotAvailable: false, operation: { status: 'failed', error: partial } });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(expect.any(Error), tavernReportContext);
  });

  it('invalidates the source baseline when Tavern apply fails before verified readback', async () => {
    tavernBridge.client.applyPrepared.mockRejectedValueOnce(new Error('controller failed'));
    const importTavernSnapshot = vi.fn(async () => READY_STATE);
    renderTavernPreview({ createTavernApplyPlan: async () => tavernApplyDraft(), importTavernSnapshot });

    expect(await settle(startApplyFlow())).toBe('apply-failed');
    expect(importTavernSnapshot).toHaveBeenCalledOnce();
    expect(preview().tavern).toMatchObject({ snapshotAvailable: false, operation: { status: 'failed' } });
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('does not replace an in-flight apply with a second capture', async () => {
    const apply = deferred<TavernApplyResult>();
    tavernBridge.client.applyPrepared.mockImplementationOnce(() => apply.promise);
    renderTavernPreview({ createTavernApplyPlan: async () => tavernApplyDraft(), importTavernSnapshot: async () => READY_STATE });

    const outcome = startApplyFlow();
    await waitFor(() => expect(tavernBridge.client.applyPrepared).toHaveBeenCalledOnce());
    run((actions) => actions.captureTavernSnapshot());
    expect(tavernBridge.client.captureSnapshot).toHaveBeenCalledOnce();
    expect(preview().tavern.operation.status).toBe('applying');

    await act(async () => apply.reject(new WorkshopTavernBridgeActionError(
      'partial-apply',
      true,
      { stage: 'apply-write', field: 'worldbook-bindings' },
    )));
    expect(await settle(outcome)).toBe('apply-failed');
    expect(preview().tavern).toMatchObject({ snapshotAvailable: false, operation: { status: 'failed' } });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(expect.any(Error), tavernReportContext);
  });
});

describe('Workshop preview artifact downloads', () => {
  beforeEach(() => {
    resetTavernBridgeTestClient();
    privateArtifacts.download.mockReset();
  });

  it('downloads artifacts concurrently within the bounded pool and keeps evidence order', async () => {
    const releaseCount = 6;
    const gates = Array.from({ length: releaseCount }, () => deferred<void>());
    let inFlight = 0;
    let peakInFlight = 0;
    privateArtifacts.download.mockImplementation(async (input) => {
      const index = Number(input.release.packageId.split('-').pop());
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      try {
        await gates[index].promise;
        return {
          release: input.release,
          releaseDocumentBytes: Uint8Array.from(input.releaseDocumentBytes),
          artifactBytes: Uint8Array.from([index + 1]),
        };
      } finally {
        inFlight -= 1;
      }
    });
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernArtifactApplyDraft(releaseCount),
    }, artifactAuthorization());

    const outcome = startApplyFlow();
    await waitFor(() => expect(privateArtifacts.download).toHaveBeenCalledTimes(4));
    expect(peakInFlight).toBe(4);

    gates[3].resolve();
    gates[1].resolve();
    await waitFor(() => expect(privateArtifacts.download).toHaveBeenCalledTimes(releaseCount));
    for (const index of [0, 2, 4, 5]) gates[index].resolve();
    expect(await settle(outcome)).toBe('applied');

    const [, , artifacts] = tavernBridge.client.prepareApply.mock.calls[0];
    expect(artifacts.map((artifact) => artifact.release.packageId)).toEqual(
      Array.from({ length: releaseCount }, (_, index) => `mod:publisher.example-${index}`),
    );
    expect(artifacts.map((artifact) => artifact.artifactBytes[0])).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('admits an oversized download alone and waits for its buffer before starting the next one', async () => {
    const first = deferred<void>();
    privateArtifacts.download.mockImplementation(async input => {
      if (input.release.packageId.endsWith('-0')) await first.promise;
      return { ...input, artifactBytes: Uint8Array.of(1) };
    });
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernArtifactApplyDraft(2, 18 * 1024 * 1024),
    }, artifactAuthorization());

    const outcome = startApplyFlow();
    await waitFor(() => expect(privateArtifacts.download).toHaveBeenCalledOnce());
    first.resolve();
    expect(await settle(outcome)).toBe('applied');
    expect(privateArtifacts.download).toHaveBeenCalledTimes(2);
  });

  it('aborts in-flight artifact downloads when one download fails', async () => {
    const gates = Array.from({ length: 4 }, () => deferred<void>());
    const inFlightSignals: Array<AbortSignal | undefined> = [];
    privateArtifacts.download.mockImplementation(async (input) => {
      const index = Number(input.release.packageId.split('-').pop());
      if (index > 0) inFlightSignals.push(input.signal);
      await gates[index].promise;
      return {
        release: input.release,
        releaseDocumentBytes: Uint8Array.from(input.releaseDocumentBytes),
        artifactBytes: Uint8Array.from([index + 1]),
      };
    });
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernArtifactApplyDraft(4),
    }, artifactAuthorization());

    const outcome = startApplyFlow();
    await waitFor(() => expect(privateArtifacts.download).toHaveBeenCalledTimes(4));
    expect(inFlightSignals).toHaveLength(3);
    for (const signal of inFlightSignals) expect(signal?.aborted).toBe(false);
    const failure = new WorkshopPrivateArtifactReadError('release-unavailable', 'artifact');
    gates[0].reject(failure);

    expect(await settle(outcome)).toBe('prepare-failed');
    expect(tavernBridge.client.prepareApply).not.toHaveBeenCalled();
    // #1289: the siblings are cancelled with a reason that only refers to the
    // failure, so their own failure handling can never rewrite it.
    for (const signal of inFlightSignals) {
      expect(signal?.aborted).toBe(true);
      expect(signal?.reason).not.toBe(failure);
      expect(signal?.reason).toBeInstanceOf(WorkshopPreviewActionSupersededError);
      expect((signal?.reason as Error).cause).toBe(failure);
    }
  });

  it.each([
    'plan-generation',
    'authorization',
    'artifact-download',
    'controller-prepare',
  ] as const)(
    'cancels stalled %s and reports its phase when preparation times out',
    async (stage) => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      let enteredStage = false;
      const stall = () => {
        enteredStage = true;
        return new Promise<never>(() => undefined);
      };
      const inFlightSignals: Array<AbortSignal | undefined> = [];
      try {
        privateArtifacts.download.mockImplementation(async (input) => {
          if (stage === 'artifact-download') {
            inFlightSignals.push(input.signal);
            return stall();
          }
          return {
            release: input.release,
            releaseDocumentBytes: Uint8Array.from(input.releaseDocumentBytes),
            artifactBytes: new Uint8Array([1]),
          };
        });
        if (stage === 'controller-prepare') {
          tavernBridge.client.prepareApply.mockImplementationOnce((_plan, _registry, _artifacts, _documents, onAction) => {
            onAction?.('action_prepare_0123456789');
            return stall();
          });
        }
        renderTavernPreview({
          createTavernApplyPlan: stage === 'plan-generation' ? stall : async () => tavernArtifactApplyDraft(),
        }, {
          require: stage === 'authorization' ? stall : async () => true,
          fetchCapability: vi.fn(async () => new Response(null)),
        });
        let outcome!: Promise<ApplyOutcome>;
        await act(async () => {
          outcome = startApplyFlow();
          await vi.waitFor(() => expect(enteredStage).toBe(true));
        });
        await clock.advance(120_000);
        expect(preview().tavern.operation.status).toBe('preparing');
        expect(tavernBridge.client.cancelPrepared).not.toHaveBeenCalled();
        if (stage === 'artifact-download') {
          expect(inFlightSignals.length).toBeGreaterThan(1);
          for (const signal of inFlightSignals) expect(signal?.aborted).toBe(false);
        }
        await clock.advance(120_000);
        expect(await settle(outcome)).toBe('prepare-failed');
        expect(preview().tavern.operation.status).toBe('failed');
        expect(tavernBridge.client.applyPrepared).not.toHaveBeenCalled();
        expect(tavernBridge.client.cancelPrepared).toHaveBeenCalled();
        // The connected host is known throughout; an action exists only once one was sent.
        const context = expect.objectContaining({ errorProjection: expect.objectContaining({
          reason: 'timeout', phase: stage, durationMs: 240_000, hostRelease: 'release-test',
        }), ...(stage === 'controller-prepare' ? { actionId: 'action_prepare_0123456789' } : {}) });
        expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(expect.any(Error), context);
        if (stage !== 'controller-prepare') {
          expect(observability.reportWorkshopClientFailure)
            .not.toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ actionId: expect.anything() }));
        }
        if (stage === 'artifact-download') {
          expect(tavernBridge.client.prepareApply).not.toHaveBeenCalled();
          for (const signal of inFlightSignals) expect(signal?.aborted).toBe(true);
        }
      } finally {
        consoleError.mockRestore();
      }
    },
  );

  it('lets an artifact that keeps making progress finish past the preparation budget', async () => {
    const started = deferred<Parameters<WorkshopPrivateArtifactClient['download']>[0]>();
    const finish = deferred<void>();
    privateArtifacts.download.mockImplementation(async (input) => {
      started.resolve(input);
      await finish.promise;
      return {
        release: input.release,
        releaseDocumentBytes: input.releaseDocumentBytes,
        artifactBytes: new Uint8Array(input.release.artifact.byteLength),
      };
    });
    renderTavernPreview({ createTavernApplyPlan: async () => tavernArtifactApplyDraft(1, 6) });

    const outcome = startApplyFlow();
    const { onProgress } = await settle(started.promise);
    for (let chunk = 0; chunk < 5; chunk++) {
      await clock.advance('50 seconds');
      onProgress?.();
    }
    expect(preview().tavern.operation.status).toBe('preparing');
    finish.resolve();
    expect(await settle(outcome)).toBe('applied');
    expect(clock.pendingSleeps()).toBe(0);
  });

  it('runs the artifact download deadline on the session clock', async () => {
    privateArtifacts.clientOptions.length = 0;
    privateArtifacts.download.mockImplementation(async (input) => ({
      release: input.release,
      releaseDocumentBytes: Uint8Array.from(input.releaseDocumentBytes),
      artifactBytes: new Uint8Array([1]),
    }));
    renderTavernPreview({ createTavernApplyPlan: async () => tavernArtifactApplyDraft() }, artifactAuthorization());
    await act(async () => { await startApplyFlow(); });
    expect(privateArtifacts.clientOptions).toHaveLength(1);
    const controllerOptions = privateArtifacts.clientOptions[0] as Parameters<typeof import('@daoyuan/previewer/workshop/client/private-artifact-fetch').createWorkshopPrivateArtifactClient>[0];

    // The controller's own options, with a capability read that never answers.
    const { createWorkshopPrivateArtifactClient: createReal } = await vi.importActual<
      typeof import('@daoyuan/previewer/workshop/client/private-artifact-fetch')
    >('@daoyuan/previewer/workshop/client/private-artifact-fetch');
    const started = deferred<RequestInit>();
    const client = createReal({
      ...controllerOptions,
      fetchCapability: (_url, init) => {
        started.resolve(init);
        return new Promise<Response>(() => undefined);
      },
    });
    const releaseDocumentBytes = new Uint8Array([1, 2, 3]);
    const digest = await digestSha256Hex(releaseDocumentBytes);
    const download = client.download({
      release: {
        packageId: 'mod:pub_v1_0123456789abcdef0123456789abcdef.private_fetch',
        version: '1.0.0',
        artifact: { sha256: '00'.repeat(32), byteLength: 1, mediaType: 'application/vnd.daoyuan.dymod+zip' },
        releaseDocumentSha256: digest,
      },
      releaseDocumentBytes,
    });
    const failed = expect(download).rejects.toMatchObject({ stage: 'transport', reason: 'temporarily-unavailable' });

    const request = await started.promise;
    await clock.advance(await clock.nextWakeUp());
    expect(request.signal?.aborted).toBe(true);
    await failed;
  });

  it('silently supersedes stalled preparation when another preview action starts', async () => {
    let stalledSignal: AbortSignal | undefined;
    privateArtifacts.download.mockImplementation((input) => {
      stalledSignal = input.signal;
      return new Promise(() => undefined);
    });
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernArtifactApplyDraft(),
    }, artifactAuthorization());

    const outcome = startApplyFlow();
    await waitFor(() => expect(privateArtifacts.download).toHaveBeenCalled());
    run((actions) => actions.resetChanges());

    expect(await settle(outcome)).toBe('prepare-failed');
    expect(stalledSignal?.aborted).toBe(true);
    expect(stalledSignal?.reason).toBeInstanceOf(WorkshopPreviewActionSupersededError);
    expect(preview().tavern.operation.status).toBe('idle');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(observability.reportWorkshopClientFailure).not.toHaveBeenCalled();
  });
});

describe('Workshop installation maintenance in the Preview session', () => {
  beforeEach(() => resetTavernBridgeTestClient());

  it('drops the Tavern baseline when an installation repair ends, but not for its own apply', async () => {
    renderTavernPreview();
    run((actions) => actions.captureTavernSnapshot());
    await waitFor(() => expect(preview().tavern.snapshotAvailable).toBe(true));

    act(() => tavernBridge.emitMutationTerminal({ kind: 'apply', outcome: 'result' }));
    expect(preview().tavern.snapshotAvailable).toBe(true);

    act(() => tavernBridge.emitMutationTerminal({ kind: 'maintenance', outcome: 'result' }));
    expect(preview().tavern.snapshotAvailable).toBe(false);
  });

  it('tells Settings what the current capture says about the directories until Tavern changes', async () => {
    const live = { reason: 'managed-worldbook-unbound' as const, affected: [], recovery: 'relink' as const };
    const state = previewViewStateSchema.parse({
      ...READY_STATE,
      card: { status: 'exact', coreVersion: '5.7.1', injection: { live, pending: [], resets: [] } },
    });
    const view = renderTavernPreview({ getSnapshot: () => state });
    run((actions) => actions.start());
    await waitFor(() => expect(preview().state.card?.injection?.live).toEqual(live));
    expect(getCapturedDirectoryInjection()).toBeNull();

    run((actions) => actions.captureTavernSnapshot());
    await waitFor(() => expect(getCapturedDirectoryInjection()).toEqual(live));
    act(() => tavernBridge.emitMutationTerminal({ kind: 'maintenance', outcome: 'result' }));
    expect(getCapturedDirectoryInjection()).toBeNull();

    run((actions) => actions.captureTavernSnapshot());
    await waitFor(() => expect(getCapturedDirectoryInjection()).toEqual(live));
    view.unmount();
    expect(getCapturedDirectoryInjection()).toBeNull();
  });

  it('clears a prepared apply after a repair without cancelling on the host', async () => {
    renderWithNotices(boundary(() => createTestPreviewSessionPort({ createTavernApplyPlan: async () => tavernApplyDraft() })));
    run((actions) => actions.captureTavernSnapshot());
    await waitFor(() => expect(preview().tavern.snapshotAvailable).toBe(true));
    run((actions) => actions.prepareTavernApply());
    await waitFor(() => expect(preview().tavern.operation.status).toBe('prepared'));

    act(() => tavernBridge.emitMutationTerminal({ kind: 'maintenance', outcome: 'result' }));
    expect(preview().tavern.operation.status).not.toBe('prepared');
    expect(preview().tavern.snapshotAvailable).toBe(false);
    // The host already discarded its preparation; a cancel would also retire the repair's new handles.
    expect(tavernBridge.client.cancelPrepared).not.toHaveBeenCalled();
  });
});

describe('Workshop preview package migration', () => {
  beforeEach(() => resetTavernBridgeTestClient());

  const CARD_STATE = { ...READY_STATE, card: { status: 'exact' as const, coreVersion: '5.2.0' } };
  const handoff: WorkshopMigrationHandoff = {
    sourceLabel: 'Bob',
    packages: [
      { packageId: 'mod:pub.one', displayName: 'One' },
      { packageId: 'mod:pub.two', displayName: 'Two' },
    ],
    bridgeSession: { releaseId: 'release-test', generation: 1 },
  };
  type Completed = Extract<WorkshopPreviewMigrationOutcome, { status: 'completed' }>;
  const completion = (fields: Partial<Completed>): Completed => ({
    status: 'completed', added: [], present: [], uninstalled: [], failed: [], dependencyConflict: false, ...fields,
  });

  /** A port whose batch adds the given packages and publishes the new state. */
  function batchingPort(addedPackageIds: readonly string[], initialState = CARD_STATE) {
    let state = initialState;
    let publish = () => undefined as void;
    const batches: unknown[] = [];
    const port: Partial<TestPreviewSessionPort> = {
      getSnapshot: () => state,
      subscribe: (listener) => {
        publish = listener;
        return () => undefined;
      },
      setPackageIntents: async (intents) => {
        batches.push(intents);
        state = {
          ...state,
          skippedIntents: intents.filter(({ packageId }) => !addedPackageIds.includes(packageId))
            .map(({ packageId }) => ({ packageId, reason: 'package-unavailable' })),
          projection: {
            ...state.projection,
            packages: [...state.projection.packages, ...addedPackageIds.map((packageId) => ({
              packageId,
              actualVersion: null,
              proposedVersion: '1.0.0',
              actual: false,
              proposed: true,
              hardPinned: false,
              intent: { operation: 'add-unlocked', version: null },
            }))],
          },
        } as unknown as typeof CARD_STATE;
        publish();
        return state;
      },
    };
    return { port, batches };
  }

  const migration: { current: ReturnType<typeof useWorkshopPreviewMigration> } = { current: null };
  function MigrationConsumer() {
    migration.current = useWorkshopPreviewMigration();
    return null;
  }

  function startMigration(migrated = handoff): Promise<WorkshopPreviewMigrationOutcome> {
    let outcome!: Promise<WorkshopPreviewMigrationOutcome>;
    act(() => {
      outcome = migration.current!.migratePackages(migrated);
    });
    return outcome;
  }

  function renderMigration(session: Partial<TestPreviewSessionPort>, children: ReactNode = null) {
    renderWithNotices(boundary(() => createTestPreviewSessionPort(session), <>
      {children}
      <MigrationConsumer />
    </>));
  }

  it('reads the card again and adds the manual packages in one batch', async () => {
    // The Worker leaves out the package it rejects.
    const { port, batches } = batchingPort(['mod:pub.one']);
    const setPackageIntent = vi.fn(async () => CARD_STATE);
    renderMigration({ ...port, setPackageIntent });

    expect(await settle(startMigration())).toEqual(completion({
      added: ['One'], failed: [{ packageId: 'mod:pub.two', displayName: 'Two', reason: 'package-unavailable' }],
    }));
    expect(tavernBridge.client.captureSnapshot).toHaveBeenCalled();
    expect(batches).toEqual([[
      { packageId: 'mod:pub.one', intent: { operation: 'add-unlocked' } },
      { packageId: 'mod:pub.two', intent: { operation: 'add-unlocked' } },
    ]]);
    expect(setPackageIntent).not.toHaveBeenCalled();
  });

  it('reports a lone package the Worker left out as not added', async () => {
    renderMigration(batchingPort([]).port);
    expect(await settle(startMigration({ ...handoff, packages: handoff.packages.slice(0, 1) })))
      .toEqual(completion({ failed: [{ packageId: 'mod:pub.one', displayName: 'One', reason: 'package-unavailable' }] }));
  });

  it('reports every package as failed when the batch fails', async () => {
    renderMigration({
      getSnapshot: () => CARD_STATE,
      setPackageIntents: async () => {
        throw new WorkshopPreviewWorkerActionError({ category: 'internal', code: 'INTERNAL' } as never);
      },
    });

    expect(await settle(startMigration())).toEqual({
      ...completion({ failed: handoff.packages }),
      failure: expect.objectContaining({ details: expect.objectContaining({ code: 'INTERNAL', operation: 'local_preview_migrate_packages' }) }),
    });
  });

  it('joins a card read already in flight instead of reading again', async () => {
    const capture = deferred<CapturedSnapshot>();
    tavernBridge.client.captureSnapshot.mockImplementationOnce(() => capture.promise);
    renderMigration(batchingPort(['mod:pub.one', 'mod:pub.two']).port, <PreviewConsumer />);

    run((actions) => actions.captureTavernSnapshot());
    await waitFor(() => expect(tavernBridge.client.captureSnapshot).toHaveBeenCalledOnce());
    const cardReads = vi.spyOn(WorkshopTavernApplyController.prototype, 'captureCurrent');
    try {
      const outcome = startMigration();
      // Migration asks for the current card while the first read is still pending.
      await waitFor(() => expect(cardReads).toHaveBeenCalledOnce());
      await act(async () => capture.resolve({ snapshotId: 'snapshot-test', snapshotBytes: new Uint8Array([1]) }));

      expect(await settle(outcome)).toEqual(completion({ added: ['One', 'Two'] }));
      // It joined that read: the Tavern was read once for both callers.
      expect(tavernBridge.client.captureSnapshot).toHaveBeenCalledOnce();
    } finally {
      cardReads.mockRestore();
    }
  });

  it('keeps existing pins and requests only missing migration packages', async () => {
    const installed = {
      ...CARD_STATE,
      projection: {
        ...CARD_STATE.projection,
        packages: [{
          packageId: 'mod:pub.one', actualVersion: '1.0.0', proposedVersion: '1.0.0',
          actual: true, proposed: true, hardPinned: true, intent: null,
        }],
      },
    } as unknown as typeof CARD_STATE;
    const { port, batches } = batchingPort(['mod:pub.two'], installed);
    renderMigration(port);

    expect(await settle(startMigration())).toEqual(completion({ added: ['Two'], present: ['One'] }));
    expect(batches).toEqual([[
      { packageId: 'mod:pub.two', intent: { operation: 'add-unlocked' } },
    ]]);
  });

  const bundleId = 'dlc:daoyuan.taohuazhuozhuo';
  /** A card whose built-in DLC is installed, or was uninstalled by the player. */
  const bundleState = (installed: boolean) => ({
    ...CARD_STATE,
    card: { status: 'exact' as const, coreVersion: '5.7.0', bundleControls: {
      directoryChanged: false,
      bundles: [{ packageId: bundleId, displayName: 'Example', installed,
        entries: [{ entryId: 'peach', enabled: true, editable: true, name: 'Peach' }] }],
    } },
  });
  const sourceSwitches = [{ entryId: 'peach', enabled: false }, { entryId: 'star', enabled: true }];

  it.each([
    ['staged', 1],
    ['unchanged', 0],
  ] as const)('previews the source switches this card has, with %s as the result', async (result, steps) => {
    let state: ReturnType<typeof bundleState> = bundleState(true);
    let publish = () => undefined as void;
    const applyDirectSwitch = vi.fn(async () => {
      state = { ...state, undoDepth: state.undoDepth + steps };
      publish();
      return state;
    });
    const setPackageIntents = vi.fn(async () => state);
    renderMigration({
      getSnapshot: () => state,
      subscribe: (listener) => { publish = listener; return () => undefined; },
      applyDirectSwitch,
      setPackageIntents,
    });
    expect(await settle(startMigration({ ...handoff, packages: [], switches: sourceSwitches })))
      .toEqual(completion({ switches: { requested: 2, matched: 1, result } }));
    expect(setPackageIntents).not.toHaveBeenCalled();
    expect(applyDirectSwitch).toHaveBeenCalledExactlyOnceWith({ kind: 'migrate-switches', switches: [sourceSwitches[0]] });
  });

  it('leaves a DLC that this card has uninstalled alone and names it', async () => {
    const setPackageIntents = vi.fn(async () => bundleState(false));
    const applyDirectSwitch = vi.fn(async () => bundleState(false));
    renderMigration({ getSnapshot: () => bundleState(false), applyDirectSwitch, setPackageIntents });
    const source = { ...handoff, packages: [{ packageId: bundleId, displayName: 'Example' }], switches: sourceSwitches };
    expect(await settle(startMigration(source)))
      .toEqual(completion({ uninstalled: ['Example'], switches: { requested: 2, matched: 0, result: 'unmatched' } }));
    expect(setPackageIntents).not.toHaveBeenCalled();
    expect(applyDirectSwitch).not.toHaveBeenCalled();
  });

  it('holds the switches back while the added packages conflict', async () => {
    const applyDirectSwitch = vi.fn(async () => bundleState(true));
    const { port } = batchingPort(['mod:pub.one', 'mod:pub.two'], {
      ...bundleState(true),
      projection: {
        ...CARD_STATE.projection,
        overlay: { ...CARD_STATE.projection.overlay, state: 'blocked', items: [{ code: 'DEPENDENCY_UNSATISFIABLE' }] },
      },
    } as unknown as typeof CARD_STATE);
    renderMigration({ ...port, applyDirectSwitch });
    expect(await settle(startMigration({ ...handoff, switches: sourceSwitches }))).toEqual(completion({
      added: ['One', 'Two'], dependencyConflict: true, switches: { requested: 2, matched: 1, result: 'held' },
    }));
    expect(applyDirectSwitch).not.toHaveBeenCalled();
  });

  it('tells a rejected switch step from an unchanged selection', async () => {
    renderMigration({
      getSnapshot: () => bundleState(true),
      applyDirectSwitch: async () => {
        throw new WorkshopPreviewWorkerActionError({ category: 'action', code: 'PACKAGE_SELECTION_INVALID', stage: null });
      },
    });
    expect(await settle(startMigration({ ...handoff, packages: [], switches: sourceSwitches })))
      .toEqual(completion({ switches: { requested: 2, matched: 1, result: 'not-applied' } }));
  });

  it('never copies switches to an owner added only by the migrated package solve', async () => {
    const packageId = 'dlc:daoyuan.taohuazhuozhuo';
    const { port } = batchingPort(['mod:pub.one', packageId]);
    const applyDirectSwitch = vi.fn(async () => CARD_STATE);
    const setPackageIntents = vi.fn(port.setPackageIntents!);
    renderMigration({ ...port, applyDirectSwitch, setPackageIntents });
    const source = { ...handoff, packages: handoff.packages.slice(0, 1), switches: [
      { entryId: 'peach', enabled: false },
    ] };
    expect(await settle(startMigration(source))).toMatchObject({ added: ['One'], switches: { requested: 1, matched: 0, result: 'unmatched' } });
    expect(setPackageIntents).toHaveBeenCalledWith(expect.any(Array));
    expect(applyDirectSwitch).not.toHaveBeenCalled();
  });

  it('rejects with the reason the Tavern bridge could not start', async () => {
    const failure = new Error('Bridge connection failed');
    tavernBridge.client.connect.mockImplementationOnce(() => { throw failure; });
    renderMigration({ getSnapshot: () => CARD_STATE });

    await expect(settle(startMigration())).rejects.toBe(failure);
    expect(tavernBridge.client.captureSnapshot).not.toHaveBeenCalled();
  });

  it('refuses a handoff from another Tavern session', async () => {
    tavernBridge.publish({ status: 'ready', releaseId: 'release-test', generation: 2, dismissible: true });
    renderMigration({ getSnapshot: () => CARD_STATE });

    expect(await settle(startMigration())).toEqual({ status: 'blocked', reason: 'session-changed' });
    expect(tavernBridge.client.captureSnapshot).not.toHaveBeenCalled();
  });

  it.each([
    // Each failure reaches the viewer through the surface that owns it: the migration's own notice,
    // Tavern's apply feedback, or the Registry notice. The fixture names and the test Registry presenter's
    // reason identify which one spoke.
    ['selection', ['One', 'Two']],
    ['Tavern capture', []],
    ['Registry capture', ['INDEX_SOURCE_UNAVAILABLE']],
  ] as const)('presents a failed migration once across %s feedback', async (failureStage, identifying) => {
    if (failureStage === 'Tavern capture') {
      tavernBridge.client.captureSnapshot.mockRejectedValueOnce(new WorkshopTavernBridgeTransportError('capture', 'timeout'));
    }
    publishWorkshopMigrationHandoff(handoff);
    renderWithNotices(boundary(() => createTestPreviewSessionPort({
      getSnapshot: () => CARD_STATE,
      importTavernSnapshot: async () => {
        if (failureStage === 'Registry capture') {
          throw new WorkshopPreviewBootstrapError('registry-load', { registryFailureReason: 'INDEX_SOURCE_UNAVAILABLE' });
        }
        return CARD_STATE;
      },
      setPackageIntents: async () => {
        throw new WorkshopPreviewWorkerActionError({ category: 'action', code: 'PACKAGE_SELECTION_INVALID', stage: null });
      },
    }), <PreviewConsumer>
      {(current) => <>
        <WorkshopPreviewFailureNotices {...current} />
        <TavernSnapshotPicker preview={current}>{() => null}</TavernSnapshotPicker>
        <WorkshopMigrationHandoffConsumer preview={current} />
      </>}
    </PreviewConsumer>));

    await act(async () => {
      await preview().actions.activateTavernBridge();
      await preview().actions.start();
    });
    const toast = await screen.findByRole('alertdialog', { hidden: true });
    for (const text of identifying) expect(toast).toHaveTextContent(text);
    expect(within(toast).getByRole('button', { name: COPY_FAILURE_DETAILS, hidden: true })).toBeInTheDocument();
    await act(async () => fireEvent.click(within(toast).getByLabelText(uiText('close'))));
    expect(screen.queryByRole('alertdialog', { hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument();
  });
});
