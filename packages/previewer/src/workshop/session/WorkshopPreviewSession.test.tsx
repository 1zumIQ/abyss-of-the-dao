/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode, useState, type ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@daoyuan/ui/toast';
const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: ToastProvider });

const observability = vi.hoisted(() => ({
  reportWorkshopClientFailure: vi.fn(),
  reportWorkshopClientWatermark: vi.fn(),
}));

const privateArtifacts = vi.hoisted(() => ({
  download: vi.fn<WorkshopPrivateArtifactClient['download']>(),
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

vi.mock('@daoyuan/workshop-observability/browser-reporter', () => observability);
vi.mock(
  '@daoyuan/previewer/workshop/client/private-artifact-fetch',
  async (importOriginal) => ({
    ...(await importOriginal()),
    createWorkshopPrivateArtifactClient: () => Object.freeze({
      download: privateArtifacts.download,
    }),
  }),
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
  type WorkshopPreviewRegistrySnapshotSourceV1,
  type WorkshopPreviewWorkerLike,
} from '@daoyuan/previewer/workshop/client/session';
import {
  WorkshopTavernBridgeActionError,
  WorkshopTavernBridgeTransportError,
  type WorkshopTavernBridgeClient,
  type WorkshopTavernBridgeState,
} from '@daoyuan/previewer/workshop/client/tavern-bridge';
import type {
  WorkshopPrivateArtifactClient,
} from '@daoyuan/previewer/workshop/client/private-artifact-fetch';
import { presentWorkshopTavernActionError } from '@daoyuan/previewer/workshop/client/tavern-action-error';
import { testRegistryFailurePresenter } from '../../../testing/registry-presentation';
import { WorkshopPrivateArtifactReadError, WorkshopPreviewImportError } from '@daoyuan/previewer/workshop/client/errors';
import { TavernSnapshotPicker } from '@daoyuan/previewer/workshop/panel/TavernSnapshotPicker';
import {
  LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
  createLocalPreviewProposalStateV1,
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualStateV1,
} from '@daoyuan/previewer/domain';
import {
  decodeWorkshopPreviewWorkerRequest,
  encodeWorkshopPreviewWorkerResponse,
  workshopPreviewWorkerCurrentViewStateSchema,
  type WorkshopPreviewWorkerResponse,
  type WorkshopPreviewWorkerViewState,
} from '@daoyuan/previewer/worker/protocol';
import {
  createEmptyLocalPreviewProjectionV1,
  createLocalPreviewProjectionV1,
} from '@daoyuan/previewer/view-model';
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
  type WorkshopPreviewMigrationOutcome,
  type WorkshopPreviewRepairOutcome,
  type WorkshopPreviewSessionFactory,
} from './WorkshopPreviewSession';
import { WorkshopMigrationHandoffConsumer } from './WorkshopMigrationHandoffConsumer';
import { WorkshopPreviewFailureNotices } from './WorkshopPreviewFailureNotices';
import { publishWorkshopMigrationHandoff } from '@daoyuan/previewer/workshop/client/migration-handoff';

const READY_STATE = workshopPreviewWorkerCurrentViewStateSchema.parse({
  analysis: {
    status: 'no-verdict',
    verdict: null,
    reason: 'pending-card-context',
  },
  readOnly: false,
  card: null,
  undoDepth: 0,
  packageIntentDirection: null,
  projection: createEmptyLocalPreviewProjectionV1(),
});

function packageItem(packageId: string): PackageIntentItem {
  return {
    packageId,
    latestRelease: {
      version: '1.0.0',
      displayName: 'Session-owned package',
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

function removedActualPackageProjection(packageId: string) {
  const actual = deepFreezeLocalPreviewValue<LocalPreviewActualStateV1>({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'exact',
    coreVersion: null,
    cardManifestHash: null,
    closureStatus: 'not-hydrated',
    availableComponents: [],
    components: [],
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
    sessionRevision: 1,
    checking: false,
    readOnly: false,
    tavernInstallationPackageIds: null,
    tavernSourcePlanRejection: { reason: 'source-evidence-unavailable', packageId: null, entryId: null },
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

function PreviewProbe({ location }: Readonly<{ location: string }>) {
  const preview = useWorkshopPreview();
  const error = preview.actionError ?? preview.registry.error;
  return (
    <div>
      <output data-testid="location">{location}</output>
      <output data-testid="reason">{preview.state.analysis.reason}</output>
      <output data-testid="registry-source">
        {preview.registry.source ?? 'none'}
      </output>
      <output data-testid="registry-status">{preview.registry.status}</output>
      <output data-testid="error-code">{error?.code ?? 'none'}</output>
      <output data-testid="error-stage">{error?.stage ?? 'none'}</output>
      <output data-testid="error-retryable">
        {error?.retryable === undefined
          ? 'none'
          : String(error.retryable)}
      </output>
      <button type="button" onClick={() => void preview.actions.start()}>
        start preview
      </button>
      {error ? <p role="alert">{preview.presentMessage(error.message, 'en')}</p> : null}
    </div>
  );
}

function PreviewIntentProbe() {
  const preview = useWorkshopPreview();
  return (
    <div>
      <output data-testid="reason">{preview.state.analysis.reason}</output>
      <button
        type="button"
        onClick={() => void preview.actions.setPackageIntent(
          'dlc:daoyuan.lazy',
          { operation: 'add-unlocked' },
        )}
      >
        add package
      </button>
      {preview.actionError ? (
        <p role="alert">{preview.presentMessage(preview.actionError.message, 'en')}</p>
      ) : null}
    </div>
  );
}

function RegistryFailurePersistenceProbe() {
  const preview = useWorkshopPreview();
  return (
    <div>
      <button type="button" onClick={() => void preview.actions.start()}>
        start unavailable registry
      </button>
      <button
        type="button"
        onClick={() => void preview.actions.importCardFile({
          size: 1,
          arrayBuffer: async () => Uint8Array.of(1).buffer,
        })}
      >
        import generic card
      </button>
      <button
        type="button"
        onClick={() => void preview.actions.setPackageIntent(
          'dlc:daoyuan.failure',
          { operation: 'add-unlocked' },
        )}
      >
        run failing action
      </button>
      <output data-testid="registry-status">{preview.registry.status}</output>
      {preview.registry.error ? (
        <p data-testid="registry-error" role="alert">
          {preview.presentMessage(preview.registry.error.message, 'en')}
        </p>
      ) : null}
      {preview.actionError ? (
        <p data-testid="action-error" role="alert">
          {preview.presentMessage(preview.actionError.message, 'en')}
        </p>
      ) : null}
    </div>
  );
}

function RepairOutcomeProbe() {
  const preview = useWorkshopPreview();
  const [outcome, setOutcome] = useState<WorkshopPreviewRepairOutcome | null>(null);
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          void preview.actions.repair().then(setOutcome);
        }}
      >
        repair preview
      </button>
      <output data-testid="repair-outcome">{outcome ?? 'none'}</output>
      {preview.actionError ? (
        <p role="alert">{preview.presentMessage(preview.actionError.message, 'en')}</p>
      ) : null}
    </div>
  );
}

function ResetChangesProbe() {
  const preview = useWorkshopPreview();
  return (
    <button type="button" onClick={() => void preview.actions.resetChanges()}>
      reset preview changes
    </button>
  );
}

function TavernApplyProbe() {
  const preview = useWorkshopPreview();
  const [outcome, setOutcome] = useState('idle');
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          void (async () => {
            try {
              const captured = await preview.actions.captureTavernSnapshot();
              if (!captured) return setOutcome('capture-failed');
              const prepared = await preview.actions.prepareTavernApply();
              if (!prepared) return setOutcome('prepare-failed');
              const applied = await preview.actions.applyTavernPrepared(
                prepared.previewId,
              );
              setOutcome(applied ? 'applied' : 'apply-failed');
            } catch {
              setOutcome('rejected');
            }
          })();
        }}
      >
        apply prepared preview
      </button>
      <button
        type="button"
        onClick={() => void preview.actions.captureTavernSnapshot()}
      >
        capture Tavern snapshot
      </button>
      <button
        type="button"
        onClick={() => void preview.actions.resetChanges()}
      >
        change preview during apply
      </button>
      <button
        type="button"
        onClick={() => void preview.actions.captureTavernSnapshot()}
      >
        reload Tavern baseline during apply
      </button>
      <output data-testid="apply-outcome">{outcome}</output>
      <output data-testid="tavern-capability">
        {String(preview.tavern.snapshotAvailable)}
      </output>
      <output data-testid="tavern-operation">
        {preview.tavern.operation.status}
      </output>
      <output data-testid="tavern-bridge-status">
        {preview.tavern.bridge.status}
      </output>
      <output data-testid="tavern-failure">
        {preview.tavern.operation.status === 'failed'
          ? 'error' in preview.tavern.operation
            ? presentWorkshopTavernActionError(preview.tavern.operation.action, preview.tavern.operation.error)
            : preview.presentMessage(preview.tavern.operation.message, 'en')
          : 'none'}
      </output>
      {preview.tavern.operation.status === 'failed' ? (
        <TavernSnapshotPicker preview={preview}>
          {() => null}
        </TavernSnapshotPicker>
      ) : null}
      {preview.actionError ? (
        <p role="alert">{preview.presentMessage(preview.actionError.message, 'en')}</p>
      ) : null}
    </div>
  );
}

function TavernOperationRouteProbe({ location }: Readonly<{
  location: string;
}>) {
  const preview = useWorkshopPreview();
  const prepared = preview.tavern.operation.status === 'prepared'
    ? preview.tavern.operation.preview
    : null;
  return (
    <div>
      <output data-testid="tavern-location">{location}</output>
      <output data-testid="tavern-route-operation">
        {preview.tavern.operation.status}
      </output>
      <output data-testid="tavern-route-snapshot">
        {String(preview.tavern.snapshotAvailable)}
      </output>
      <button
        type="button"
        onClick={() => void preview.actions.captureTavernSnapshot()}
      >
        import Tavern route baseline
      </button>
      <button
        type="button"
        onClick={() => void preview.actions.prepareTavernApply()}
      >
        prepare Tavern route apply
      </button>
      <button
        disabled={!prepared}
        type="button"
        onClick={() => {
          if (prepared) {
            void preview.actions.applyTavernPrepared(prepared.previewId);
          }
        }}
      >
        apply Tavern route preparation
      </button>
    </div>
  );
}

function StableClientProbe() {
  const { actions } = useWorkshopPreviewClient();
  return (
    <button type="button" onClick={() => void actions.start()}>
      start indexed preview
    </button>
  );
}

function PackageSelectionProbe({
  packageId,
}: Readonly<{
  packageId: string;
}>) {
  const { selection } = useWorkshopPreviewPackage(packageId);
  return (
    <output data-testid={`selection-${packageId}`}>
      {[
        selection.actualVersion ?? 'none',
        String(selection.actual),
        String(selection.proposed),
        selection.intent?.operation ?? 'none',
      ].join('|')}
    </output>
  );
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
    getRegistrySnapshotSource: () => 'current',
    subscribe: () => () => undefined,
    connect: () => () => undefined,
    dispose: () => undefined,
    start: async () => READY_STATE,
    importCardFile: async () => READY_STATE,
    importCardBytes: async () => READY_STATE,
    importTavernSnapshot: async () => READY_STATE,
    setPackageIntent: async () => READY_STATE,
    setPackageIntents: async () => READY_STATE,
    repair: async () => READY_STATE,
    undo: async () => READY_STATE,
    resetChanges: async () => READY_STATE,
    applyDirectSwitch: async () => READY_STATE,
    selectComponent: async () => READY_STATE,
    applyPackageContent: async () => READY_STATE,
    createTavernApplyPlan: async () => {
      throw new Error('unused Tavern apply test seam');
    },
    loadLocalPreviewNodeDetail: async () => {
      throw new Error('unused local detail test seam');
    },
    loadLocalPreviewEntryContentDetail: async () => {
      throw new Error('unused local entry detail test seam');
    },
    ...overrides,
  };
}

function renderTavernPreview(
  session: Partial<TestPreviewSessionPort> = {},
  artifactAuthorization?: ComponentProps<typeof WorkshopPreviewSessionBoundary>['artifactAuthorization'],
) {
  return renderWithNotices(
    <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
      artifactAuthorization={artifactAuthorization}
      createSession={() => createTestPreviewSessionPort(session)}
    >
      <TavernApplyProbe />
    </WorkshopPreviewSessionBoundary>,
  );
}

function tavernApplyPlan() {
  return {
    source: 'daoyuan-workshop-tavern-apply-worker' as const,
    type: 'apply-plan' as const,
    requestId: 'request-test',
    sessionRevision: 1,
    plan: {
      kind: 'source-target' as const,
      snapshotId: 'snapshot-test',
      registry: {
        trustDomain: 'preview' as const,
        generation: '1',
        indexSha256: 'a'.repeat(64),
      },
      evidence: [],
      source: {
        componentSelection: null,
        packages: [],
        cardRegexes: [],
        primaryWorldbooks: [],
      },
      target: {
        componentSelection: {
          coreVersion: '5.2.0',
          cardManifestHash: `sha256:${'f'.repeat(64)}`,
          selectedComponentIds: [],
        },
        packages: [],
        cardRegexes: [],
        primaryWorldbooks: [],
      },
    },
    releaseDocuments: [],
  };
}

function tavernApplyDraft() {
  return {
    workerResponse: tavernApplyPlan(),
    registrySnapshot: {
      descriptorBytes: new Uint8Array([8, 9]),
      indexBytes: new Uint8Array([10, 11]),
    },
  };
}

function deferredGate(): Readonly<{
  promise: Promise<void>;
  resolve(): void;
  reject(error: unknown): void;
}> {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function tavernArtifactApplyDraft(releaseCount = 2) {
  const releases = Array.from({ length: releaseCount }, (_, index) => ({
    packageId: `mod:publisher.example-${index}`,
    version: '1.0.0',
    artifact: {
      sha256: String(index).padStart(2, '0').repeat(32),
      byteLength: 1,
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
    registrySnapshot: {
      descriptorBytes: new Uint8Array([8, 9]),
      indexBytes: new Uint8Array([10, 11]),
    },
  };
}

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
  tavernBridge.client.applyPrepared.mockResolvedValue({
    sourceSnapshotId: 'snapshot-test',
    snapshotId: 'snapshot-final',
    snapshotBytes: tavernBridge.finalSnapshotBytes,
    partial: false,
  });
  tavernBridge.client.cancelPrepared.mockResolvedValue(undefined);
}

describe('Workshop preview React session boundary', () => {
  it('survives StrictMode replay and child navigation, then ends on unmount', async () => {
    const fakeWorker = createRespondingWorker();
    const registryLoad = vi.fn(async () => ({
      source: 'current' as const,
      descriptorBytes: new Uint8Array([1]),
      indexBytes: new Uint8Array([2]),
    }));
    const workerFactory = vi.fn(() => fakeWorker.worker);
    const createSession = vi.fn(() => new WorkshopPreviewSession({
      workerFactory,
      registryBytes: { loadForWorker: registryLoad },
      registryResources: { fetchReleaseDocuments: async () => [] },
      lifecycleTarget: null,
      createActionId: () => 'provider_bootstrap',
    }));

    const view = renderWithNotices(
      <StrictMode>
        <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
          <PreviewProbe location="directory" />
        </WorkshopPreviewSessionBoundary>
      </StrictMode>,
    );

    expect(screen.getByTestId('reason')).toHaveTextContent('initializing');
    expect(createSession).not.toHaveBeenCalled();
    expect(workerFactory).not.toHaveBeenCalled();
    expect(registryLoad).not.toHaveBeenCalled();
    expect(fakeWorker.requests).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'start preview' }));
    await waitFor(() => expect(screen.getByTestId('reason')).toHaveTextContent(
      'pending-card-context',
    ));
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(workerFactory).toHaveBeenCalledTimes(1);
    expect(registryLoad).toHaveBeenCalledTimes(1);
    expect(fakeWorker.requests).toEqual(['bootstrap-registry']);
    expect(screen.getByTestId('registry-source')).toHaveTextContent('current');
    expect(fakeWorker.terminate).not.toHaveBeenCalled();

    view.rerender(
      <StrictMode>
        <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
          <PreviewProbe location="package" />
        </WorkshopPreviewSessionBoundary>
      </StrictMode>,
    );
    expect(screen.getByTestId('location')).toHaveTextContent('package');
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(fakeWorker.terminate).not.toHaveBeenCalled();

    view.unmount();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fakeWorker.terminate).toHaveBeenCalledTimes(1);
  });

  it('starts the same package idle after a failed Boundary is replaced', async () => {
    const item = packageItem('dlc:daoyuan.session_failed');
    const failedView = renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
        createSession={() => createTestPreviewSessionPort({
          setPackageIntent: async () => {
            throw new WorkshopPreviewWorkerActionError({
              category: 'action',
              code: 'PACKAGE_SELECTION_INVALID',
              stage: null,
            });
          },
        })}
      >
        <PackageIntentCard item={item} />
      </WorkshopPreviewSessionBoundary>,
    );

    fireEvent.click(screen.getByRole('button', { name: "Install" }));
    await screen.findByRole('button', { name: "Retry" });
    failedView.unmount();

    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
        createSession={() => createTestPreviewSessionPort()}
      >
        <PackageIntentCard item={item} />
      </WorkshopPreviewSessionBoundary>,
    );

    expect(screen.getByRole('button', { name: "Install" })).toBeEnabled();
    expect(screen.queryByRole('button', { name: "Retry" }))
      .not.toBeInTheDocument();
  });

  it('does not let an old pending package command poison a new Boundary', async () => {
    const item = packageItem('dlc:daoyuan.session_pending');
    let rejectIntent!: (error: Error) => void;
    const pendingIntent = new Promise<WorkshopPreviewWorkerViewState>(
      (_resolve, reject) => {
        rejectIntent = reject;
      },
    );
    const pendingView = renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
        createSession={() => createTestPreviewSessionPort({
          setPackageIntent: () => pendingIntent,
        })}
      >
        <PackageIntentCard item={item} />
      </WorkshopPreviewSessionBoundary>,
    );

    fireEvent.click(screen.getByRole('button', { name: "Install" }));
    await waitFor(() => expect(screen.getByRole('button', { name: "Install" }))
      .toHaveAttribute('aria-busy', 'true'));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    pendingView.unmount();

    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
        createSession={() => createTestPreviewSessionPort()}
      >
        <PackageIntentCard item={item} />
      </WorkshopPreviewSessionBoundary>,
    );
    expect(screen.getByRole('button', { name: "Install" })).toBeEnabled();

    await act(async () => {
      rejectIntent(new Error('old package intent rejected'));
    });
    expect(screen.queryByRole('button', { name: "Retry" }))
      .not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Install" })).toBeEnabled();
  });

  it('keeps separated package consumers synchronized while a command is pending', async () => {
    const item = packageItem('dlc:daoyuan.session_pending_sync');
    let resolveIntent!: (state: WorkshopPreviewWorkerViewState) => void;
    const pendingIntent = new Promise<WorkshopPreviewWorkerViewState>(
      (resolve) => {
        resolveIntent = resolve;
      },
    );
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
        createSession={() => createTestPreviewSessionPort({
          setPackageIntent: () => pendingIntent,
        })}
      >
        <PackageIntentCard item={item} />
      </WorkshopPreviewSessionBoundary>,
    );

    const install = screen.getByRole('button', { name: "Install" });
    fireEvent.click(install);

    await waitFor(() => expect(screen.getByRole('button', { name: "Install" }))
      .toHaveAttribute('aria-busy', 'true'));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('group', {
      name: "Session-owned package installation plan",
    })).toHaveAttribute('aria-busy', 'true');
    expect(install).toBeDisabled();
    expect(install).toHaveAccessibleDescription("Updating installation plan");
    expect(screen.getByLabelText("Pin Session-owned package version")).toBeDisabled();

    await act(async () => resolveIntent(READY_STATE));
    expect(install).toHaveAttribute('aria-busy', 'false');
    expect(install).toBeEnabled();
  });

  it('retries a failed package command with the same intent', async () => {
    const item = packageItem('dlc:daoyuan.session_retry');
    const setPackageIntent = vi.fn()
      .mockRejectedValueOnce(new WorkshopPreviewWorkerActionError({
        category: 'action',
        code: 'PACKAGE_SELECTION_INVALID',
        stage: null,
      }))
      .mockResolvedValueOnce(READY_STATE);
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
        createSession={() => createTestPreviewSessionPort({ setPackageIntent })}
      >
        <PackageIntentCard item={item} />
      </WorkshopPreviewSessionBoundary>,
    );

    fireEvent.click(screen.getByRole('button', { name: "Install" }));
    fireEvent.click(await screen.findByRole('button', { name: "Retry" }));

    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledTimes(2));
    expect(setPackageIntent).toHaveBeenNthCalledWith(1, item.packageId, {
      operation: 'add-unlocked',
    });
    expect(setPackageIntent).toHaveBeenNthCalledWith(2, item.packageId, {
      operation: 'add-unlocked',
    });
    await waitFor(() => expect(screen.queryByRole('button', { name: "Retry" }))
      .not.toBeInTheDocument());
  });

  it('retains a failed pin choice and resets it after retry succeeds', async () => {
    const item = packageItem('dlc:daoyuan.session_pin_retry');
    const setPackageIntent = vi.fn()
      .mockRejectedValueOnce(new WorkshopPreviewWorkerActionError({
        category: 'action',
        code: 'PACKAGE_SELECTION_INVALID',
        stage: null,
      }))
      .mockResolvedValueOnce(READY_STATE);
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
        createSession={() => createTestPreviewSessionPort({ setPackageIntent })}
      >
        <PackageIntentCard item={item} />
      </WorkshopPreviewSessionBoundary>,
    );

    const select = screen.getByLabelText(
      "Pin Session-owned package version",
    );
    fireEvent.change(select, { target: { value: '1.0.0' } });
    await screen.findByRole('button', { name: "Retry" });
    expect(select).toHaveValue('1.0.0');

    fireEvent.click(screen.getByRole('button', { name: "Retry" }));
    await waitFor(() => expect(screen.getByLabelText(
      "Pin Session-owned package version",
    )).toHaveValue(''));
  });

  it('resets a failed pin choice after a different intent succeeds', async () => {
    const item = packageItem('dlc:daoyuan.session_pin_alternate');
    const setPackageIntent = vi.fn()
      .mockRejectedValueOnce(new WorkshopPreviewWorkerActionError({
        category: 'action',
        code: 'PACKAGE_SELECTION_INVALID',
        stage: null,
      }))
      .mockResolvedValueOnce(READY_STATE);
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
        createSession={() => createTestPreviewSessionPort({ setPackageIntent })}
      >
        <PackageIntentCard item={item} />
      </WorkshopPreviewSessionBoundary>,
    );

    const select = screen.getByLabelText(
      "Pin Session-owned package version",
    );
    fireEvent.change(select, { target: { value: '1.0.0' } });
    await screen.findByRole('button', { name: "Retry" });
    fireEvent.click(screen.getByRole('button', { name: "Install" }));

    await waitFor(() => expect(screen.getByLabelText(
      "Pin Session-owned package version",
    )).toHaveValue(''));
    expect(setPackageIntent).toHaveBeenLastCalledWith(item.packageId, {
      operation: 'add-unlocked',
    });
  });

  it.each([
    'current',
    'last-known-good',
  ] satisfies WorkshopPreviewRegistrySnapshotSourceV1[])(
    'exposes the accepted %s source without public snapshot payloads',
    async (source) => {
      const fakeWorker = createRespondingWorker();
      const createSession = () => new WorkshopPreviewSession({
        workerFactory: () => fakeWorker.worker,
        registryBytes: {
          loadForWorker: async () => ({
            source,
            descriptorBytes: new Uint8Array([11]),
            indexBytes: new Uint8Array([22]),
          }),
        },
        registryResources: { fetchReleaseDocuments: async () => [] },
        lifecycleTarget: null,
        createActionId: () => `provider_${source}`,
      });

      renderWithNotices(
        <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
          <PreviewProbe location="directory" />
        </WorkshopPreviewSessionBoundary>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'start preview' }));
      await waitFor(() => {
        expect(screen.getByTestId('registry-source')).toHaveTextContent(source);
      });
    },
  );

  it('maps unknown asynchronous details to one privacy-safe error', async () => {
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

    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
        <PreviewProbe location="directory" />
      </WorkshopPreviewSessionBoundary>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'start preview' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        "UNKNOWN",
      );
    });
    expect(document.body).not.toHaveTextContent(privateDetail);
    expect(screen.getByTestId('error-code')).toHaveTextContent(
      'registry-unavailable',
    );
    expect(screen.getByTestId('error-stage')).toHaveTextContent('registry-load');
    expect(screen.getByTestId('error-retryable')).toHaveTextContent('true');
    expect(screen.getByRole('alert')).not.toHaveTextContent("Installed character card content remains visible");
  });

  it('keeps Registry unavailability after a successful generic card import', async () => {
    const importCardFile = vi.fn(async () => READY_STATE);
    const session = createTestPreviewSessionPort({
      start: async () => {
        throw new WorkshopPreviewBootstrapError('registry-load', {
          workerFailure: {
            category: 'registry',
            code: 'REGISTRY_INVALID',
            stage: null,
          },
          registryFailureReason: 'INDEX_INTEGRITY_INVALID',
        });
      },
      importCardFile,
      setPackageIntent: async () => {
        throw new WorkshopPreviewWorkerActionError({
          category: 'resolver',
          code: 'RESOLVER_FAILED',
          stage: 'worker-runtime',
        });
      },
      getRegistrySnapshotSource: () => null,
    });
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={() => session}>
        <RegistryFailurePersistenceProbe />
      </WorkshopPreviewSessionBoundary>,
    );

    fireEvent.click(screen.getByRole('button', {
      name: 'start unavailable registry',
    }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(
      "INDEX_INTEGRITY_INVALID",
    ));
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

    fireEvent.click(screen.getByRole('button', { name: 'run failing action' }));
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    expect(screen.getByTestId('registry-error')).toBeInTheDocument();
    expect(screen.getByTestId('action-error')).toHaveTextContent(
      "Checks failed",
    );

    fireEvent.click(screen.getByRole('button', { name: 'import generic card' }));
    await waitFor(() => expect(importCardFile).toHaveBeenCalledOnce());
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByTestId('registry-error')).toHaveTextContent(
      "INDEX_INTEGRITY_INVALID",
    );
    expect(screen.queryByTestId('action-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('registry-status')).toHaveTextContent('unavailable');
  });

  it('keeps a late Registry failure after a newer action succeeds', async () => {
    let rejectStart!: (reason: unknown) => void;
    const start = vi.fn(() => new Promise<typeof READY_STATE>((_resolve, reject) => {
      rejectStart = reject;
    }));
    const importCardFile = vi.fn(async () => READY_STATE);
    const session = createTestPreviewSessionPort({
      start,
      importCardFile,
      getRegistrySnapshotSource: () => null,
    });
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={() => session}>
        <RegistryFailurePersistenceProbe />
      </WorkshopPreviewSessionBoundary>,
    );

    fireEvent.click(screen.getByRole('button', {
      name: 'start unavailable registry',
    }));
    await waitFor(() => expect(start).toHaveBeenCalledOnce());

    fireEvent.click(screen.getByRole('button', { name: 'import generic card' }));
    await waitFor(() => expect(importCardFile).toHaveBeenCalledOnce());

    await act(async () => {
      rejectStart(new WorkshopPreviewBootstrapError('registry-load', {
        registryFailureReason: 'INDEX_INTEGRITY_INVALID',
      }));
    });

    await waitFor(() => expect(screen.getByTestId('registry-status'))
      .toHaveTextContent('unavailable'));
    expect(screen.getByTestId('registry-error')).toHaveTextContent(
      "INDEX_INTEGRITY_INVALID",
    );
    expect(screen.queryByTestId('action-error')).not.toBeInTheDocument();
  });

  it('clears Registry unavailability only after an accepted retry', async () => {
    let source: WorkshopPreviewRegistrySnapshotSourceV1 | null = null;
    let attempts = 0;
    const listeners = new Set<() => void>();
    const session = createTestPreviewSessionPort({
      getRegistrySnapshotSource: () => source,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      start: async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new WorkshopPreviewBootstrapError('registry-load', {
            workerFailure: {
              category: 'registry',
              code: 'REGISTRY_INVALID',
              stage: null,
            },
            registryFailureReason: 'INDEX_INTEGRITY_INVALID',
          });
        }
        source = 'current';
        for (const listener of listeners) listener();
        return READY_STATE;
      },
    });
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={() => session}>
        <PreviewProbe location="retry" />
      </WorkshopPreviewSessionBoundary>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'start preview' }));
    await waitFor(() => expect(screen.getByTestId('registry-status'))
      .toHaveTextContent('unavailable'));

    fireEvent.click(screen.getByRole('button', { name: 'start preview' }));
    await waitFor(() => expect(screen.getByTestId('registry-status'))
      .toHaveTextContent('available'));
    expect(screen.getByTestId('registry-source')).toHaveTextContent('current');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    [
      'session-module-load',
      'SESSION_MODULE_LOAD_FAILED',
      true,
      'check-incomplete',
      "Checks incomplete",
    ],
    [
      'session-create',
      'SESSION_CREATE_FAILED',
      true,
      'check-incomplete',
      "Checks incomplete",
    ],
    [
      'worker-construction',
      'WORKER_CONSTRUCTION_FAILED',
      true,
      'check-engine-unavailable',
      "Checks could not start",
    ],
    [
      'worker-load',
      'WORKER_LOAD_FAILED',
      true,
      'check-engine-unavailable',
      "Checks could not start",
    ],
    [
      'worker-communication',
      'WORKER_COMMUNICATION_FAILED',
      true,
      'check-engine-failed',
      "Checks failed",
    ],
    [
      'registry-load',
      'REGISTRY_LOAD_FAILED',
      true,
      'registry-unavailable',
      "UNKNOWN",
    ],
    [
      'worker-bootstrap',
      'WORKER_BOOTSTRAP_FAILED',
      true,
      'check-incomplete',
      "Checks incomplete",
    ],
  ] as const)(
    'presents and reports safe %s diagnostics',
    async (stage, code, retryable, uiCode, message) => {
      observability.reportWorkshopClientFailure.mockClear();
      const cause = new SyntaxError('Registry transfer could not be decoded');
      const failure = new WorkshopPreviewBootstrapError(stage, { cause });
      const createSession = () => {
        throw failure;
      };
      renderWithNotices(
        <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
          <PreviewProbe location="directory" />
        </WorkshopPreviewSessionBoundary>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'start preview' }));
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(
        message,
      ));
      expect(screen.getByTestId('error-code')).toHaveTextContent(
        uiCode,
      );
      expect(screen.getByTestId('error-stage')).toHaveTextContent(stage);
      expect(screen.getByTestId('error-retryable')).toHaveTextContent(
        String(retryable),
      );
      expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(
        failure,
        expect.objectContaining({
          subsystem: stage === 'registry-load' ? 'registry' : 'session',
          operation: 'local_preview_start',
          retryable,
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

  it('coalesces concurrent first starts behind one lazy session', async () => {
    const fakeWorker = createRespondingWorker();
    const registryLoad = vi.fn(async () => ({
      source: 'current' as const,
      descriptorBytes: new Uint8Array([1]),
      indexBytes: new Uint8Array([2]),
    }));
    const workerFactory = vi.fn(() => fakeWorker.worker);
    const createSession = vi.fn(async () => new WorkshopPreviewSession({
      workerFactory,
      registryBytes: { loadForWorker: registryLoad },
      registryResources: { fetchReleaseDocuments: async () => [] },
      lifecycleTarget: null,
      createActionId: () => 'coalesced_bootstrap',
    }));

    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
        <PreviewProbe location="directory" />
      </WorkshopPreviewSessionBoundary>,
    );

    const start = screen.getByRole('button', { name: 'start preview' });
    fireEvent.click(start);
    fireEvent.click(start);

    await waitFor(() => expect(screen.getByTestId('reason')).toHaveTextContent(
      'pending-card-context',
    ));
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(workerFactory).toHaveBeenCalledTimes(1);
    expect(registryLoad).toHaveBeenCalledTimes(1);
    expect(fakeWorker.requests).toEqual(['bootstrap-registry']);
  });

  it('reports one water level per session when a check nears the closure budget', async () => {
    let currentState = READY_STATE;
    let revision = 1;
    const listeners = new Set<() => void>();
    const createSession = vi.fn<WorkshopPreviewSessionFactory>(() => (
      createTestPreviewSessionPort({
        getSnapshot: () => currentState,
        getRevision: () => revision,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      })
    ));
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
        <StableClientProbe />
      </WorkshopPreviewSessionBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'start indexed preview' }));
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));
    observability.reportWorkshopClientWatermark.mockClear();

    currentState = workshopPreviewWorkerCurrentViewStateSchema.parse({
      ...READY_STATE,
      projection: {
        ...createEmptyLocalPreviewProjectionV1(),
        closure: { releases: 600, entries: 9_000, releaseDocumentBytes: 1 },
      },
    });
    revision += 1;
    await act(async () => {
      for (const listener of listeners) listener();
    });

    expect(observability.reportWorkshopClientWatermark).toHaveBeenCalledTimes(1);
    expect(observability.reportWorkshopClientWatermark).toHaveBeenCalledWith({
      operation: 'local_preview_check',
      counters: { releases: 600, entries: 9_000, releaseDocumentBytes: 1 },
    });

    // The same water level never reports twice in one session.
    revision += 1;
    await act(async () => {
      for (const listener of listeners) listener();
    });
    expect(observability.reportWorkshopClientWatermark).toHaveBeenCalledTimes(1);

    // A projection below the ratio stays silent.
    currentState = workshopPreviewWorkerCurrentViewStateSchema.parse({
      ...READY_STATE,
      projection: {
        ...createEmptyLocalPreviewProjectionV1(),
        closure: { releases: 1, entries: 1, releaseDocumentBytes: 1 },
      },
    });
    revision += 1;
    await act(async () => {
      for (const listener of listeners) listener();
    });
    expect(observability.reportWorkshopClientWatermark).toHaveBeenCalledTimes(1);
  });

  it('retains removed actual state without changing another package selection', async () => {
    let currentState = READY_STATE;
    let revision = 1;
    const listeners = new Set<() => void>();
    const createSession = vi.fn<WorkshopPreviewSessionFactory>(() => (
      createTestPreviewSessionPort({
        getSnapshot: () => currentState,
        getRevision: () => revision,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      })
    ));
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
        <StableClientProbe />
        <PackageSelectionProbe packageId="dlc:daoyuan.a" />
        <PackageSelectionProbe packageId="dlc:daoyuan.b" />
      </WorkshopPreviewSessionBoundary>,
    );

    fireEvent.click(screen.getByRole('button', {
      name: 'start indexed preview',
    }));
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));

    currentState = workshopPreviewWorkerCurrentViewStateSchema.parse({
      ...READY_STATE,
      projection: removedActualPackageProjection('dlc:daoyuan.a'),
    });
    revision += 1;
    await act(async () => {
      for (const listener of listeners) listener();
    });

    expect(screen.getByTestId('selection-dlc:daoyuan.a'))
      .toHaveTextContent('1.0.0|true|false|remove');
    expect(screen.getByTestId('selection-dlc:daoyuan.b'))
      .toHaveTextContent('none|false|false|none');

  });

  it('clears a rejected lazy loader so the next intent can retry', async () => {
    const setPackageIntent = vi.fn(async () => READY_STATE);
    const dispose = vi.fn();
    const session = createTestPreviewSessionPort({
      dispose,
      setPackageIntent,
    });
    const createSession = vi.fn<WorkshopPreviewSessionFactory>()
      .mockRejectedValueOnce(new Error('chunk unavailable'))
      .mockResolvedValue(session);
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
        <PreviewIntentProbe />
      </WorkshopPreviewSessionBoundary>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'add package' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(
      "Checks incomplete",
    ));
    fireEvent.click(screen.getByRole('button', { name: 'add package' }));

    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledTimes(1));
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(dispose).not.toHaveBeenCalled();
  });

  it('disposes a session that resolves after its boundary unmounts', async () => {
    let resolveSession!: (session: Awaited<
      ReturnType<WorkshopPreviewSessionFactory>
    >) => void;
    const dispose = vi.fn();
    const subscribe = vi.fn(() => () => undefined);
    const connect = vi.fn(() => () => undefined);
    const session = createTestPreviewSessionPort({
      subscribe,
      connect,
      dispose,
    });
    const createSession: WorkshopPreviewSessionFactory = () => new Promise(
      (resolve) => {
        resolveSession = resolve;
      },
    );
    const view = renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
        <PreviewIntentProbe />
      </WorkshopPreviewSessionBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'add package' }));
    await act(async () => {
      await Promise.resolve();
    });

    view.unmount();
    await act(async () => {
      resolveSession(session);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(subscribe).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it('drops late session notifications after unmount during start', async () => {
    let resolveStart!: (state: typeof READY_STATE) => void;
    const listeners = new Set<() => void>();
    const disconnect = vi.fn();
    const dispose = vi.fn();
    const start = vi.fn(() => new Promise<typeof READY_STATE>((resolve) => {
      resolveStart = resolve;
    }));
    const session = createTestPreviewSessionPort({
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      connect: () => disconnect,
      dispose,
      start,
    });
    const view = renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={() => session}>
        <PreviewProbe location="directory" />
      </WorkshopPreviewSessionBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'start preview' }));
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
      resolveStart(READY_STATE);
      for (const listener of listeners) listener();
      await Promise.resolve();
    });
    expect(listeners.size).toBe(0);
  });

  it('reports repair outcome from the session undo depth change', async () => {
    let currentState = READY_STATE;
    let pendingChange = true;
    const listeners = new Set<() => void>();
    const createSession = vi.fn<WorkshopPreviewSessionFactory>(() => (
      createTestPreviewSessionPort({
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
      })
    ));

    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
        <RepairOutcomeProbe />
      </WorkshopPreviewSessionBoundary>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'repair preview' }));
    await waitFor(() => {
      expect(screen.getByTestId('repair-outcome')).toHaveTextContent('applied');
    });

    fireEvent.click(screen.getByRole('button', { name: 'repair preview' }));
    await waitFor(() => {
      expect(screen.getByTestId('repair-outcome')).toHaveTextContent('unchanged');
    });
  });

  it('routes reset through one session action', async () => {
    const resetChanges = vi.fn(async () => READY_STATE);
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
        createSession={() => createTestPreviewSessionPort({ resetChanges })}
      >
        <ResetChangesProbe />
      </WorkshopPreviewSessionBoundary>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'reset preview changes' }));

    await waitFor(() => expect(resetChanges).toHaveBeenCalledOnce());
  });

  it('copies the audited Worker code and stage when automatic snapshot checking fails', async () => {
    resetTavernBridgeTestClient();
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    try {
      renderTavernPreview({
        importTavernSnapshot: async () => { throw new WorkshopPreviewImportError('automatic-check',
          new WorkshopPreviewWorkerActionError({ category: 'internal', code: 'INTERNAL', stage: null, failureId,
            diagnostic: { stage: 'automatic-check', code: 'LOCAL_PREVIEW_PROJECTION_INVALID' } }),
        ); },
      });
      fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));
      const toast = within(await screen.findByRole('alertdialog', { hidden: true }));
      fireEvent.click(toast.getByRole('button', { name: "Copy error", hidden: true }));
      await waitFor(() => expect(writeText).toHaveBeenCalled());
      const copied = writeText.mock.calls[0]![0];
      for (const value of [failureId, 'LOCAL_PREVIEW_PROJECTION_INVALID', 'automatic-check', 'capture_tavern_snapshot']) {
        expect(copied).toContain(value);
      }
      expect(copied).not.toContain('check-engine-failed');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('imports the verified Tavern readback as the next baseline after apply', async () => {
    resetTavernBridgeTestClient();
    const importTavernSnapshot = vi.fn(async () => READY_STATE);
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernApplyDraft(),
      importTavernSnapshot,
    });

    fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));

    await waitFor(() => {
      expect(screen.getByTestId('apply-outcome')).toHaveTextContent('applied');
    });
    expect(tavernBridge.client.prepareApply).toHaveBeenLastCalledWith(
      expect.objectContaining({ snapshotId: 'snapshot-test' }),
      {
        descriptorBytes: new Uint8Array([8, 9]),
        indexBytes: new Uint8Array([10, 11]),
      },
      [],
    );
    expect(importTavernSnapshot).toHaveBeenNthCalledWith(2, {
      snapshotId: 'snapshot-final',
      snapshotBytes: tavernBridge.finalSnapshotBytes,
    });
  });

  it('does not let a late capture overwrite newer Preview work', async () => {
    resetTavernBridgeTestClient();
    type CapturedSnapshot = Awaited<ReturnType<
      WorkshopTavernBridgeClient['captureSnapshot']
    >>;
    let resolveCapture!: (snapshot: CapturedSnapshot) => void;
    tavernBridge.client.captureSnapshot.mockImplementationOnce(() => (
      new Promise<CapturedSnapshot>((resolve) => {
        resolveCapture = resolve;
      })
    ));
    const importTavernSnapshot = vi.fn(async () => READY_STATE);
    const resetChanges = vi.fn(async () => READY_STATE);
    renderTavernPreview({
      importTavernSnapshot,
      resetChanges,
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'capture Tavern snapshot',
    }));
    await waitFor(() => {
      expect(tavernBridge.client.captureSnapshot).toHaveBeenCalledOnce();
    });
    fireEvent.click(screen.getByRole('button', {
      name: 'change preview during apply',
    }));
    await waitFor(() => expect(resetChanges).toHaveBeenCalledOnce());
    await act(async () => resolveCapture({
      snapshotId: 'snapshot-late',
      snapshotBytes: new Uint8Array([9]),
    }));

    expect(importTavernSnapshot).not.toHaveBeenCalled();
    expect(screen.getByTestId('tavern-capability')).toHaveTextContent('false');
    expect(screen.getByTestId('tavern-operation')).toHaveTextContent('idle');
  });

  it('admits only one capture transaction at a time', async () => {
    resetTavernBridgeTestClient();
    type CapturedSnapshot = Awaited<ReturnType<
      WorkshopTavernBridgeClient['captureSnapshot']
    >>;
    let resolveCapture!: (snapshot: CapturedSnapshot) => void;
    tavernBridge.client.captureSnapshot.mockImplementationOnce(() => (
      new Promise<CapturedSnapshot>((resolve) => {
        resolveCapture = resolve;
      })
    ));
    renderTavernPreview();

    const capture = screen.getByRole('button', {
      name: 'capture Tavern snapshot',
    });
    fireEvent.click(capture);
    fireEvent.click(capture);
    await waitFor(() => {
      expect(screen.getByTestId('tavern-operation')).toHaveTextContent(
        'capturing',
      );
    });
    expect(tavernBridge.client.captureSnapshot).toHaveBeenCalledOnce();

    await act(async () => resolveCapture({
      snapshotId: 'snapshot-test',
      snapshotBytes: new Uint8Array([1]),
    }));
    await waitFor(() => {
      expect(screen.getByTestId('tavern-operation')).toHaveTextContent('idle');
    });
  });

  it('keeps prepared and applying operations across child-route remounts', async () => {
    resetTavernBridgeTestClient();
    type TavernApplyResult = Awaited<
      ReturnType<typeof tavernBridge.client.applyPrepared>
    >;
    let resolveApply!: (result: TavernApplyResult) => void;
    tavernBridge.client.applyPrepared.mockImplementationOnce(
      (_previewId, onState) => {
        onState?.({ state: 'mutating' });
        return new Promise((resolve) => {
          resolveApply = resolve;
        });
      },
    );
    const createSession = () => createTestPreviewSessionPort({
      createTavernApplyPlan: async () => tavernApplyDraft(),
    });
    const view = renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
        <TavernOperationRouteProbe location="directory" />
      </WorkshopPreviewSessionBoundary>,
    );

    fireEvent.click(screen.getByRole('button', {
      name: 'import Tavern route baseline',
    }));
    await waitFor(() => {
      expect(screen.getByTestId('tavern-route-snapshot')).toHaveTextContent(
        'true',
      );
    });
    fireEvent.click(screen.getByRole('button', {
      name: 'prepare Tavern route apply',
    }));
    await waitFor(() => {
      expect(screen.getByTestId('tavern-route-operation')).toHaveTextContent(
        'prepared',
      );
    });

    view.rerender(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
        <TavernOperationRouteProbe key="package" location="package" />
      </WorkshopPreviewSessionBoundary>,
    );
    expect(screen.getByTestId('tavern-location')).toHaveTextContent('package');
    expect(screen.getByTestId('tavern-route-operation')).toHaveTextContent(
      'prepared',
    );

    fireEvent.click(screen.getByRole('button', {
      name: 'apply Tavern route preparation',
    }));
    await waitFor(() => {
      expect(screen.getByTestId('tavern-route-operation')).toHaveTextContent(
        'applying',
      );
    });
    view.rerender(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
        <TavernOperationRouteProbe key="details" location="details" />
      </WorkshopPreviewSessionBoundary>,
    );
    expect(screen.getByTestId('tavern-location')).toHaveTextContent('details');
    expect(screen.getByTestId('tavern-route-operation')).toHaveTextContent(
      'applying',
    );

    await act(async () => resolveApply({
      sourceSnapshotId: 'snapshot-test',
      snapshotId: 'snapshot-final',
      snapshotBytes: tavernBridge.finalSnapshotBytes,
      partial: false,
    }));
    await waitFor(() => {
      expect(screen.getByTestId('tavern-route-operation')).toHaveTextContent(
        'idle',
      );
    });
  });

  it('exports the controller field and reason with the same reported action identity', async () => {
    resetTavernBridgeTestClient();
    const failureId = '136b2384-8f2d-42a5-b753-ad9cd15721a1';
    const actionId = 'action_08e060bf570974a0a73559d4b1c946af2b44';
    observability.reportWorkshopClientFailure.mockReturnValueOnce(failureId);
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    try {
      tavernBridge.client.captureSnapshot.mockRejectedValueOnce(new WorkshopTavernBridgeActionError(
        'host-incompatible', false,
        { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'worldbook-binding-missing' }, actionId,
      ));
      renderTavernPreview();
      fireEvent.click(screen.getByRole('button', { name: 'capture Tavern snapshot' }));
      const copy = within(await screen.findByRole('alertdialog', { hidden: true }))
        .getByRole('button', { name: "Copy error", hidden: true });
      fireEvent.click(copy);
      await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
      const exported = writeText.mock.calls[0]?.[0];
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
    resetTavernBridgeTestClient();
    observability.reportWorkshopClientFailure.mockClear();
    renderTavernPreview();

    fireEvent.click(screen.getByRole('button', {
      name: 'reload Tavern baseline during apply',
    }));
    await waitFor(() => {
      expect(screen.getByTestId('tavern-capability')).toHaveTextContent(
        'true',
      );
    });
    tavernBridge.client.captureSnapshot.mockRejectedValueOnce(
      new WorkshopTavernBridgeTransportError('capture', 'timeout'),
    );

    fireEvent.click(screen.getByRole('button', {
      name: 'capture Tavern snapshot',
    }));
    await waitFor(() => {
      expect(screen.getByTestId('tavern-operation')).toHaveTextContent(
        'failed',
      );
    });
    expect(screen.getByTestId('tavern-failure')).toHaveTextContent(
      "operation did not finish",
    );
    expect(screen.getByTestId('tavern-failure')).not.toHaveTextContent(
      "automatic check engine",
    );
    expect(screen.getByTestId('tavern-capability')).toHaveTextContent('false');
    expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(
      expect.any(Error), expect.objectContaining({ subsystem: 'session', operation: expect.stringMatching(/^tavern_/u) }),
    );
  });

  it('classifies bridge activation failures as transport failures', async () => {
    resetTavernBridgeTestClient();
    const privateDetail = 'private bridge activation detail';
    tavernBridge.client.connect.mockImplementationOnce(() => {
      throw new Error(privateDetail);
    });
    renderTavernPreview();

    fireEvent.click(screen.getByRole('button', {
      name: 'capture Tavern snapshot',
    }));
    await waitFor(() => {
      expect(screen.getByTestId('tavern-operation')).toHaveTextContent(
        'failed',
      );
    });

    expect(screen.getByTestId('tavern-failure')).toHaveTextContent(
      "operation did not finish",
    );
    expect(screen.getByTestId('tavern-failure')).not.toHaveTextContent(
      privateDetail,
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(
      expect.any(Error), expect.objectContaining({ subsystem: 'session', operation: expect.stringMatching(/^tavern_/u) }),
    );
  });

  it('keeps a matching verified result authoritative after bridge invalidation', async () => {
    resetTavernBridgeTestClient();
    tavernBridge.client.applyPrepared.mockImplementationOnce(async () => {
      tavernBridge.publish({
        status: 'invalidated',
        reason: 'character-changed',
        dismissible: false,
      });
      return {
        sourceSnapshotId: 'snapshot-test',
        snapshotId: 'snapshot-final',
        snapshotBytes: tavernBridge.finalSnapshotBytes,
        partial: false,
      };
    });
    const importTavernSnapshot = vi.fn(async () => READY_STATE);
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernApplyDraft(),
      importTavernSnapshot,
    });

    fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));
    await waitFor(() => {
      expect(screen.getByTestId('apply-outcome')).toHaveTextContent('applied');
    });
    expect(screen.getByTestId('tavern-bridge-status')).toHaveTextContent(
      'invalidated',
    );
    expect(importTavernSnapshot).toHaveBeenNthCalledWith(2, {
      snapshotId: 'snapshot-final',
      snapshotBytes: tavernBridge.finalSnapshotBytes,
    });
    expect(screen.getByTestId('tavern-capability')).toHaveTextContent('true');
  });

  it('stores known Tavern prepare failures for picker projection', async () => {
    resetTavernBridgeTestClient();
    tavernBridge.client.prepareApply.mockRejectedValueOnce(
      new WorkshopTavernBridgeActionError(
        'ownership-ambiguous',
        false,
        { stage: 'action-input', field: 'plan' },
      ),
    );
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernApplyDraft(),
    });

    fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));

    await waitFor(() => {
      expect(screen.getByTestId('apply-outcome')).toHaveTextContent(
        'prepare-failed',
      );
    });
    expect(screen.getByTestId('tavern-operation')).toHaveTextContent('failed');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it.each(['prepare', 'apply'] as const)('keeps a snapshot capacity refusal visible and unreported during %s', async (phase) => {
    resetTavernBridgeTestClient();
    const failure = new WorkshopTavernBridgeActionError('verification-failed', false, {
      stage: 'target-materialization', field: 'snapshot', reason: 'size-limit-exceeded',
    });
    const operation = phase === 'prepare' ? tavernBridge.client.prepareApply : tavernBridge.client.applyPrepared;
    operation.mockRejectedValueOnce(failure);
    renderTavernPreview({ createTavernApplyPlan: async () => tavernApplyDraft() });

    fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));
    await waitFor(() => expect(screen.getByTestId('apply-outcome')).toHaveTextContent(`${phase}-failed`));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('read capacity limit');
    expect(alert).not.toHaveTextContent(/retry/i);
    expect(observability.reportWorkshopClientFailure).not.toHaveBeenCalled();
  });

  it.each([
    ['temporarily-unavailable', "Installation content is temporarily unavailable"],
    ['authorization-required', 'sign in again'],
    ['verification-failed', 'Installation content failed validation'],
  ] as const)('shows a dismissible %s artifact failure again after retry', async (reason, message) => {
    resetTavernBridgeTestClient();
    privateArtifacts.download.mockReset();
    privateArtifacts.download.mockRejectedValue(new WorkshopPrivateArtifactReadError(reason));
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernArtifactApplyDraft(),
    }, {
      require: vi.fn(async () => true),
      fetchCapability: vi.fn(async () => new Response(null)),
    });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(message);
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(screen.getByTestId('apply-outcome')).toHaveTextContent('prepare-failed');
      expect(screen.getByTestId('tavern-capability')).toHaveTextContent('true');
      fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText("Close"));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    }
    expect(tavernBridge.client.applyPrepared).not.toHaveBeenCalled();
  });

  it('projects local plan validation into the same Tavern feedback', async () => {
    resetTavernBridgeTestClient();
    renderTavernPreview({
      createTavernApplyPlan: async () => {
        throw new WorkshopPreviewWorkerActionError({
          category: 'action', code: 'CARD_ANALYSIS_INCOMPLETE', stage: null,
        });
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));
    expect(await screen.findByRole('alert'))
      .toHaveTextContent("Checks incomplete");
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(tavernBridge.client.prepareApply).not.toHaveBeenCalled();
  });

  it('downloads artifacts concurrently within the bounded pool and keeps evidence order', async () => {
    resetTavernBridgeTestClient();
    privateArtifacts.download.mockReset();
    const releaseCount = 6;
    const gates = Array.from({ length: releaseCount }, () => deferredGate());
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
    const view = renderTavernPreview({
      createTavernApplyPlan: async () => tavernArtifactApplyDraft(releaseCount),
    }, {
      require: vi.fn(async () => true),
      fetchCapability: vi.fn(async () => new Response(null)),
    });

    fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));
    await waitFor(() => {
      expect(privateArtifacts.download).toHaveBeenCalledTimes(4);
    });
    expect(peakInFlight).toBe(4);

    gates[3].resolve();
    gates[1].resolve();
    await waitFor(() => {
      expect(privateArtifacts.download).toHaveBeenCalledTimes(releaseCount);
    });
    gates[0].resolve();
    gates[2].resolve();
    gates[4].resolve();
    gates[5].resolve();
    await waitFor(() => {
      expect(screen.getByTestId('apply-outcome')).toHaveTextContent('applied');
    });

    const [, , artifacts] = tavernBridge.client.prepareApply.mock.calls[0];
    expect(artifacts.map((artifact) => artifact.release.packageId)).toEqual(
      Array.from(
        { length: releaseCount },
        (_, index) => `mod:publisher.example-${index}`,
      ),
    );
    expect(artifacts.map((artifact) => artifact.artifactBytes[0])).toEqual(
      [1, 2, 3, 4, 5, 6],
    );
    view.unmount();
  });

  it('aborts in-flight artifact downloads when one download fails', async () => {
    resetTavernBridgeTestClient();
    privateArtifacts.download.mockReset();
    const gates = Array.from({ length: 4 }, () => deferredGate());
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
    const view = renderTavernPreview({
      createTavernApplyPlan: async () => tavernArtifactApplyDraft(4),
    }, {
      require: vi.fn(async () => true),
      fetchCapability: vi.fn(async () => new Response(null)),
    });

    fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));
    await waitFor(() => {
      expect(privateArtifacts.download).toHaveBeenCalledTimes(4);
    });
    expect(inFlightSignals).toHaveLength(3);
    for (const signal of inFlightSignals) expect(signal?.aborted).toBe(false);
    gates[0].reject(new WorkshopPrivateArtifactReadError(
      'release-unavailable',
      'artifact',
    ));
    await waitFor(() => {
      expect(screen.getByTestId('apply-outcome')).toHaveTextContent(
        'prepare-failed',
      );
    });

    expect(tavernBridge.client.prepareApply).not.toHaveBeenCalled();
    for (const signal of inFlightSignals) {
      expect(signal?.aborted).toBe(true);
    }
    view.unmount();
  });

  it.each([
    'plan-generation',
    'authorization',
    'artifact-download',
    'controller-prepare',
  ] as const)(
    'cancels stalled %s and reports its phase when preparation times out',
    async (stage) => {
      vi.useFakeTimers();
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      let enteredStage = false;
      const stall = () => {
        enteredStage = true;
        return new Promise<never>(() => undefined);
      };
      const inFlightSignals: Array<AbortSignal | undefined> = [];
      try {
        resetTavernBridgeTestClient();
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
        if (stage === 'controller-prepare') tavernBridge.client.prepareApply.mockImplementationOnce(stall);
        const view = renderTavernPreview({
          createTavernApplyPlan: stage === 'plan-generation' ? stall : async () => tavernArtifactApplyDraft(),
        }, {
          require: stage === 'authorization' ? stall : async () => true,
          fetchCapability: vi.fn(async () => new Response(null)),
        });
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));
          await vi.waitFor(() => expect(enteredStage).toBe(true));
        });
        await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
        expect(screen.getByTestId('tavern-operation')).toHaveTextContent('preparing');
        expect(tavernBridge.client.cancelPrepared).not.toHaveBeenCalled();
        if (stage === 'artifact-download') {
          expect(inFlightSignals.length).toBeGreaterThan(1);
          for (const signal of inFlightSignals) expect(signal?.aborted).toBe(false);
        }
        await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
        expect(screen.getByTestId('apply-outcome')).toHaveTextContent('prepare-failed');
        expect(screen.getByTestId('tavern-operation')).toHaveTextContent('failed');
        expect(tavernBridge.client.applyPrepared).not.toHaveBeenCalled();
        expect(tavernBridge.client.cancelPrepared).toHaveBeenCalled();
        expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(
          expect.any(Error), expect.objectContaining({ errorProjection: expect.objectContaining({
            reason: 'timeout', phase: stage, durationMs: 240_000,
          }) }),
        );
        if (stage === 'artifact-download') {
          expect(tavernBridge.client.prepareApply).not.toHaveBeenCalled();
          for (const signal of inFlightSignals) expect(signal?.aborted).toBe(true);
        }
        view.unmount();
      } finally {
        consoleError.mockRestore();
        vi.useRealTimers();
      }
    },
  );

  it('silently supersedes stalled preparation when another preview action starts', async () => {
    resetTavernBridgeTestClient();
    observability.reportWorkshopClientFailure.mockClear();
    privateArtifacts.download.mockReset();
    let stalledSignal: AbortSignal | undefined;
    privateArtifacts.download.mockImplementation((input) => {
      stalledSignal = input.signal;
      return new Promise(() => undefined);
    });
    const view = renderTavernPreview({
      createTavernApplyPlan: async () => tavernArtifactApplyDraft(),
    }, {
      require: vi.fn(async () => true),
      fetchCapability: vi.fn(async () => new Response(null)),
    });

    fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));
    await waitFor(() => expect(privateArtifacts.download).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'change preview during apply' }));

    await waitFor(() => {
      expect(screen.getByTestId('apply-outcome')).toHaveTextContent(
        'prepare-failed',
      );
    });
    expect(stalledSignal?.aborted).toBe(true);
    expect(stalledSignal?.reason).toBeInstanceOf(
      WorkshopPreviewActionSupersededError,
    );
    expect(screen.getByTestId('tavern-operation')).toHaveTextContent('idle');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(observability.reportWorkshopClientFailure).not.toHaveBeenCalled();
    view.unmount();
  });

  it('stores known Tavern apply failures and invalidates the source baseline', async () => {
    resetTavernBridgeTestClient();
    tavernBridge.client.applyPrepared.mockRejectedValueOnce(
      new WorkshopTavernBridgeActionError(
        'partial-apply',
        true,
        { stage: 'apply-write', field: 'worldbook-bindings' },
      ),
    );
    const importTavernSnapshot = vi.fn(async () => READY_STATE);
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernApplyDraft(),
      importTavernSnapshot,
    });

    fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));

    await waitFor(() => {
      expect(screen.getByTestId('apply-outcome')).toHaveTextContent(
        'apply-failed',
      );
    });
    expect(importTavernSnapshot).toHaveBeenCalledOnce();
    expect(screen.getByTestId('tavern-capability')).toHaveTextContent('false');
    expect(screen.getByTestId('tavern-operation')).toHaveTextContent('failed');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(
      expect.any(Error), expect.objectContaining({ subsystem: 'session', operation: expect.stringMatching(/^tavern_/u) }),
    );
  });

  it('invalidates the source baseline when Tavern apply fails before verified readback', async () => {
    resetTavernBridgeTestClient();
    tavernBridge.client.applyPrepared.mockRejectedValueOnce(
      new Error('controller failed'),
    );
    const importTavernSnapshot = vi.fn(async () => READY_STATE);
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernApplyDraft(),
      importTavernSnapshot,
    });

    fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));

    await waitFor(() => {
      expect(screen.getByTestId('apply-outcome'))
        .toHaveTextContent('apply-failed');
    });
    expect(importTavernSnapshot).toHaveBeenCalledOnce();
    expect(screen.getByTestId('tavern-capability')).toHaveTextContent('false');
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('does not replace an in-flight apply with a second capture', async () => {
    resetTavernBridgeTestClient();
    let rejectApply!: (error: unknown) => void;
    tavernBridge.client.applyPrepared.mockImplementationOnce(() => (
      new Promise((_, reject) => {
        rejectApply = reject;
      })
    ));
    const importTavernSnapshot = vi.fn(async () => READY_STATE);
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernApplyDraft(),
      importTavernSnapshot,
    });

    fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));
    await waitFor(() => expect(tavernBridge.client.applyPrepared).toHaveBeenCalledOnce());

    fireEvent.click(screen.getByRole('button', {
      name: 'reload Tavern baseline during apply',
    }));
    expect(tavernBridge.client.captureSnapshot).toHaveBeenCalledOnce();
    expect(screen.getByTestId('tavern-operation')).toHaveTextContent(
      'applying',
    );
    await act(async () => {
      rejectApply(new WorkshopTavernBridgeActionError(
        'partial-apply',
        true,
        { stage: 'apply-write', field: 'worldbook-bindings' },
      ));
    });

    await waitFor(() => {
      expect(screen.getByTestId('apply-outcome')).toHaveTextContent(
        'apply-failed',
      );
    });
    expect(screen.getByTestId('tavern-capability')).toHaveTextContent('false');
    expect(screen.getByTestId('tavern-operation')).toHaveTextContent('failed');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(observability.reportWorkshopClientFailure).toHaveBeenCalledWith(
      expect.any(Error), expect.objectContaining({ subsystem: 'session', operation: expect.stringMatching(/^tavern_/u) }),
    );
  });

  it('reports a reread requirement when the applied readback cannot be imported', async () => {
    resetTavernBridgeTestClient();
    const importTavernSnapshot = vi.fn(async ({ snapshotId }: {
      snapshotId: string;
    }) => {
      if (snapshotId === 'snapshot-final') {
        throw new WorkshopPreviewWorkerActionError({
          category: 'internal',
          code: 'INTERNAL',
          stage: null,
        });
      }
      return READY_STATE;
    });
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernApplyDraft(),
      importTavernSnapshot,
    });

    fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));

    await waitFor(() => {
      expect(screen.getByTestId('apply-outcome'))
        .toHaveTextContent('applied');
    });
    expect(importTavernSnapshot).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('alert')).toHaveTextContent("Read the current character again");
    expect(screen.getByTestId('tavern-capability')).toHaveTextContent('false');
  });

  it('keeps durable Tavern apply success when the local preview changes in flight', async () => {
    resetTavernBridgeTestClient();
    type TavernApplyResult = Awaited<
      ReturnType<typeof tavernBridge.client.applyPrepared>
    >;
    let resolveApply!: (result: TavernApplyResult) => void;
    tavernBridge.client.applyPrepared.mockImplementationOnce(() => (
      new Promise<TavernApplyResult>((resolve) => {
        resolveApply = resolve;
      })
    ));
    let revision = 1;
    const importTavernSnapshot = vi.fn(async () => READY_STATE);
    const resetChanges = vi.fn(async () => {
      revision += 1;
      return READY_STATE;
    });
    renderTavernPreview({
      createTavernApplyPlan: async () => tavernApplyDraft(),
      getRevision: () => revision,
      importTavernSnapshot,
      resetChanges,
    });

    fireEvent.click(screen.getByRole('button', { name: 'apply prepared preview' }));
    await waitFor(() => expect(tavernBridge.client.applyPrepared).toHaveBeenCalledOnce());

    fireEvent.click(screen.getByRole('button', { name: 'change preview during apply' }));
    await waitFor(() => expect(resetChanges).toHaveBeenCalledOnce());
    expect(screen.getByTestId('tavern-operation')).toHaveTextContent(
      'applying',
    );
    await act(async () => {
      resolveApply({
        sourceSnapshotId: 'snapshot-test',
        snapshotId: 'snapshot-final',
        snapshotBytes: tavernBridge.finalSnapshotBytes,
        partial: false,
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('apply-outcome')).toHaveTextContent('applied');
    });
    expect(screen.getByRole('alert')).toHaveTextContent("Read the current character again");
    expect(screen.getByTestId('tavern-capability')).toHaveTextContent('false');
  });

  it('reports a failed resolver repair with its safe engine stage', async () => {
    observability.reportWorkshopClientFailure.mockClear();
    const createSession = vi.fn<WorkshopPreviewSessionFactory>(() => (
      createTestPreviewSessionPort({
        repair: async () => {
          throw new WorkshopPreviewWorkerActionError({
            category: 'resolver',
            code: 'RESOLVER_FAILED',
            stage: 'wasm-initialization',
          });
        },
      })
    ));
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
        <RepairOutcomeProbe />
      </WorkshopPreviewSessionBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'repair preview' }));
    await waitFor(() => {
      expect(screen.getByTestId('repair-outcome')).toHaveTextContent('failed');
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      "Checks could not start",
    );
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

describe('Workshop installation maintenance in the Preview session', () => {
  it('drops the Tavern baseline when an installation repair ends, but not for its own apply', async () => {
    resetTavernBridgeTestClient();
    renderTavernPreview();
    fireEvent.click(screen.getByRole('button', { name: 'capture Tavern snapshot' }));
    await waitFor(() => expect(screen.getByTestId('tavern-capability')).toHaveTextContent('true'));

    act(() => tavernBridge.emitMutationTerminal({ kind: 'apply', outcome: 'result' }));
    expect(screen.getByTestId('tavern-capability')).toHaveTextContent('true');

    act(() => tavernBridge.emitMutationTerminal({ kind: 'maintenance', outcome: 'result' }));
    expect(screen.getByTestId('tavern-capability')).toHaveTextContent('false');
  });

  it('clears a prepared apply after a repair without cancelling on the host', async () => {
    resetTavernBridgeTestClient();
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
        createSession={() => createTestPreviewSessionPort({ createTavernApplyPlan: async () => tavernApplyDraft() })}
      >
        <TavernOperationRouteProbe location="directory" />
      </WorkshopPreviewSessionBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'import Tavern route baseline' }));
    await waitFor(() => expect(screen.getByTestId('tavern-route-snapshot')).toHaveTextContent('true'));
    fireEvent.click(screen.getByRole('button', { name: 'prepare Tavern route apply' }));
    await waitFor(() => expect(screen.getByTestId('tavern-route-operation')).toHaveTextContent('prepared'));

    act(() => tavernBridge.emitMutationTerminal({ kind: 'maintenance', outcome: 'result' }));
    expect(screen.getByTestId('tavern-route-operation')).not.toHaveTextContent('prepared');
    expect(screen.getByTestId('tavern-route-snapshot')).toHaveTextContent('false');
    // The host already discarded its preparation; a cancel would also retire the repair's new handles.
    expect(tavernBridge.client.cancelPrepared).not.toHaveBeenCalled();
  });

  const CARD_STATE = { ...READY_STATE, card: { status: 'exact' as const, coreVersion: '5.2.0' } };
  const handoff = {
    sourceLabel: 'Bob',
    packages: [
      { packageId: 'mod:pub.one', displayName: 'One' },
      { packageId: 'mod:pub.two', displayName: 'Two' },
    ],
    bridgeReleaseId: 'release-test',
    bridgeGeneration: 1,
  };

  /** A port whose batch adds the given packages and publishes the new state. */
  function batchingPort(addedPackageIds: readonly string[]) {
    let state = CARD_STATE;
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
          ...CARD_STATE,
          projection: {
            ...CARD_STATE.projection,
            packages: addedPackageIds.map((packageId) => ({
              packageId,
              actualVersion: null,
              proposedVersion: '1.0.0',
              actual: false,
              proposed: true,
              hardPinned: false,
              intent: { operation: 'add-unlocked', version: null },
            })),
          },
        } as unknown as typeof CARD_STATE;
        publish();
        return state;
      },
    };
    return { port, batches };
  }

  function renderMigration(session: Partial<TestPreviewSessionPort>, migrated = handoff) {
    const outcomes: WorkshopPreviewMigrationOutcome[] = [];
    function MigrationProbe() {
      const migration = useWorkshopPreviewMigration();
      return (
        <button type="button" onClick={() => void migration?.migratePackages(migrated).then((outcome) => outcomes.push(outcome))}>
          migrate
        </button>
      );
    }
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
        createSession={() => createTestPreviewSessionPort(session)}
      >
        <MigrationProbe />
      </WorkshopPreviewSessionBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'migrate' }));
    return outcomes;
  }

  it('reads the card again and adds the manual packages in one batch', async () => {
    resetTavernBridgeTestClient();
    // The Worker leaves out the package it rejects.
    const { port, batches } = batchingPort(['mod:pub.one']);
    const setPackageIntent = vi.fn(async () => CARD_STATE);
    const outcomes = renderMigration({ ...port, setPackageIntent });

    await waitFor(() => expect(outcomes).toHaveLength(1));
    expect(tavernBridge.client.captureSnapshot).toHaveBeenCalled();
    expect(batches).toEqual([[
      { packageId: 'mod:pub.one', intent: { operation: 'add-unlocked' } },
      { packageId: 'mod:pub.two', intent: { operation: 'add-unlocked' } },
    ]]);
    expect(setPackageIntent).not.toHaveBeenCalled();
    expect(outcomes[0]).toEqual({ status: 'completed', added: ['One'], failed: ['Two'] });
  });

  it('reports a lone package the Worker left out as not added', async () => {
    resetTavernBridgeTestClient();
    const { port } = batchingPort([]);
    const outcomes = renderMigration(port, { ...handoff, packages: handoff.packages.slice(0, 1) });
    await waitFor(() => expect(outcomes).toEqual([
      { status: 'completed', added: [], failed: ['One'] },
    ]));
  });

  it('reports every package as failed when the batch fails', async () => {
    resetTavernBridgeTestClient();
    const outcomes = renderMigration({
      getSnapshot: () => CARD_STATE,
      setPackageIntents: async () => {
        throw new WorkshopPreviewWorkerActionError({ category: 'internal', code: 'INTERNAL' } as never);
      },
    });

    await waitFor(() => expect(outcomes).toEqual([
      expect.objectContaining({
        status: 'completed', added: [], failed: ['One', 'Two'],
        failure: expect.objectContaining({ diagnosticCode: 'INTERNAL' }),
      }),
    ]));
  });

  it.each(['selection', 'Tavern capture', 'Registry capture'] as const)('presents a failed migration once across %s feedback', async (failureStage) => {
    resetTavernBridgeTestClient();
    if (failureStage === 'Tavern capture') {
      tavernBridge.client.captureSnapshot.mockRejectedValueOnce(new WorkshopTavernBridgeTransportError('capture', 'timeout'));
    }
    const packages = Array.from({ length: 148 }, (_, index) => ({
      packageId: `mod:pub.historical-${index}`,
      displayName: `Historical extension ${index + 1}`,
    }));
    publishWorkshopMigrationHandoff({ ...handoff, packages });
    function MigrationFeedback() {
      const preview = useWorkshopPreview();
      return <>
        <button type="button" onClick={async () => {
          await preview.actions.activateTavernBridge();
          await preview.actions.start();
        }}>Read migration target</button>
        <WorkshopPreviewFailureNotices {...preview} />
        <TavernSnapshotPicker preview={preview}>{() => null}</TavernSnapshotPicker>
        <WorkshopMigrationHandoffConsumer preview={preview} />
      </>;
    }
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
        createSession={() => createTestPreviewSessionPort({
          getSnapshot: () => ({ ...CARD_STATE, card: { status: 'exact', coreVersion: '5.5.2' } }),
          importTavernSnapshot: async () => {
            if (failureStage === 'Registry capture') {
              throw new WorkshopPreviewBootstrapError('registry-load', { registryFailureReason: 'INDEX_SOURCE_UNAVAILABLE' });
            }
            return CARD_STATE;
          },
          setPackageIntents: async () => {
            throw new WorkshopPreviewWorkerActionError({ category: 'action', code: 'PACKAGE_SELECTION_INVALID', stage: null });
          },
        })}
      >
        <MigrationFeedback />
      </WorkshopPreviewSessionBoundary>,
    );

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Read migration target' })));
    const expected = failureStage === 'selection' ? 'Added 0 of 148 extensions'
      : failureStage === 'Tavern capture' ? 'operation did not finish' : 'INDEX_SOURCE_UNAVAILABLE';
    await waitFor(() => expect(screen.getAllByRole('alertdialog', { hidden: true })
      .map((toast) => toast.textContent).join(' ')).toContain(expected));
    expect(screen.getAllByRole('alertdialog', { hidden: true })).toHaveLength(1);
    const toast = screen.getByRole('alertdialog', { hidden: true });
    expect(within(toast).getByRole('button', { name: 'Copy error', hidden: true })).toBeInTheDocument();
    await act(async () => fireEvent.click(within(toast).getByLabelText('Close')));
    expect(screen.queryByRole('alertdialog', { hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument();
  });

  it('joins a card read already in flight instead of reading again', async () => {
    resetTavernBridgeTestClient();
    type CapturedSnapshot = Awaited<ReturnType<WorkshopTavernBridgeClient['captureSnapshot']>>;
    let resolveCapture!: (snapshot: CapturedSnapshot) => void;
    tavernBridge.client.captureSnapshot.mockImplementationOnce(() => (
      new Promise<CapturedSnapshot>((resolve) => {
        resolveCapture = resolve;
      })
    ));
    const outcomes: WorkshopPreviewMigrationOutcome[] = [];
    function MigrationProbe() {
      const migration = useWorkshopPreviewMigration();
      return (
        <button type="button" onClick={() => void migration?.migratePackages(handoff).then((outcome) => outcomes.push(outcome))}>
          migrate
        </button>
      );
    }
    renderWithNotices(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter}
        createSession={() => createTestPreviewSessionPort(batchingPort(['mod:pub.one', 'mod:pub.two']).port)}
      >
        <TavernOperationRouteProbe location="directory" />
        <MigrationProbe />
      </WorkshopPreviewSessionBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'import Tavern route baseline' }));
    await waitFor(() => expect(tavernBridge.client.captureSnapshot).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: 'migrate' }));
    // Migration reaches its card read while the first read is still pending.
    await act(() => new Promise((resolve) => { setTimeout(resolve, 0); }));
    await act(async () => resolveCapture({ snapshotId: 'snapshot-test', snapshotBytes: new Uint8Array([1]) }));

    await waitFor(() => expect(outcomes).toEqual([{ status: 'completed', added: ['One', 'Two'], failed: [] }]));
    expect(tavernBridge.client.captureSnapshot).toHaveBeenCalledOnce();
  });

  it('adds nothing when the freshly read card already has an installation', async () => {
    resetTavernBridgeTestClient();
    const setPackageIntents = vi.fn(async () => CARD_STATE);
    const installed = {
      ...CARD_STATE,
      projection: {
        ...CARD_STATE.projection,
        packages: [{
          packageId: 'mod:pub.old',
          actualVersion: '1.0.0',
          proposedVersion: '1.0.0',
          actual: true,
          proposed: true,
          hardPinned: false,
          intent: null,
        }],
      },
    } as unknown as typeof CARD_STATE;
    const outcomes = renderMigration({ getSnapshot: () => installed, setPackageIntents });

    await waitFor(() => expect(outcomes).toEqual([{ status: 'blocked', reason: 'installation-present' }]));
    expect(setPackageIntents).not.toHaveBeenCalled();
  });

  it('refuses a handoff from another Tavern session', async () => {
    resetTavernBridgeTestClient();
    tavernBridge.publish({ status: 'ready', releaseId: 'release-test', generation: 2, dismissible: true });
    const outcomes = renderMigration({ getSnapshot: () => CARD_STATE });

    await waitFor(() => expect(outcomes).toEqual([{ status: 'blocked', reason: 'session-changed' }]));
    expect(tavernBridge.client.captureSnapshot).not.toHaveBeenCalled();
  });
});
