import { tavernApplyResponseFor } from '../../../testing/tavern-apply';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';

import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from '@daoyuan/previewer/domain/local-snapshot';
import { LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 } from '@daoyuan/previewer/domain/limits';
import { createLocalPreviewProposalStateV1 } from '@daoyuan/previewer/domain/proposal';
import { type LocalPreviewActualStateV1 } from '@daoyuan/previewer/domain/actual-state';
import { RegistrySnapshotFreshnessError } from '@daoyuan/domain/registry/snapshot';
import type { WorkshopTavernApplyPlanFailureEvidenceV1 } from '@daoyuan/previewer/domain/tavern-apply-rejection';
import { WorkshopRegistrySnapshotUnavailableError } from '@daoyuan/domain/registry/consumer-failure';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/empty-projection';
import { createLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/projection';
import { previewViewStateSchema } from '@daoyuan/previewer/testing/workshop-preview-context';
import {
  decodeWorkshopLocalPreviewDetailRequest,
  encodeWorkshopLocalPreviewDetailResponse,
  type WorkshopLocalPreviewDetailRequest,
  type WorkshopLocalPreviewDetailResponse,
} from '@daoyuan/previewer/worker/detail-protocol';
import {
  decodeWorkshopPreviewWorkerRequest,
  encodeWorkshopPreviewWorkerResponse,
  projectWorkshopWorkerException,
  type WorkshopPreviewWorkerRequest,
  type WorkshopPreviewWorkerResponse,
  type WorkshopPreviewWorkerViewState,
} from '@daoyuan/previewer/worker/protocol';
import {
  decodeWorkshopTavernApplyWorkerRequest,
  encodeWorkshopTavernApplyWorkerResponse,
  type WorkshopTavernApplyWorkerRequest,
  type WorkshopTavernApplyWorkerResponse,
} from '@daoyuan/previewer/worker/tavern-apply-protocol';

import {
  WorkshopPreviewActionSupersededError,
  WorkshopPreviewBootstrapError,
  WorkshopPreviewSessionTerminatedError,
  WorkshopPreviewWorkerActionError,
  WorkshopPreviewWorkerProtocolError,
  WorkshopPreviewWorkerRuntimeError,
  WorkshopPreviewImportError,
  WorkshopTavernApplyPlanError,
} from './errors';
import {
  WorkshopPreviewReleaseDocumentReadError,
  WorkshopPreviewSession,
  type WorkshopPreviewLifecycleTarget,
  type WorkshopPreviewWorkerLike,
  type WorkshopPreviewCardFile,
} from './session';
import { createWorkshopPreviewRegistryResourceBytesPort } from './release-document-fetch';

type PackageIntentFixture = Readonly<{
  packageId: string;
  operation: 'add-unlocked';
  version: null;
}>;

type ViewStateOverrides = Omit<
  Partial<WorkshopPreviewWorkerViewState>,
  'projection'
> & Readonly<{
  projection?: WorkshopPreviewWorkerViewState['projection'];
  packageIntents?: readonly PackageIntentFixture[];
}>;

function projectionWithPackageIntents(
  packageIntents: readonly PackageIntentFixture[],
): WorkshopPreviewWorkerViewState['projection'] {
  return createLocalPreviewProjectionV1({
    registryIndex: null,
    actual: null,
    closure: null,
    packageContent: new Map(),
    packageIntents: new Map(packageIntents.map(({ packageId, ...intent }) => (
      [packageId, intent] as const
    ))),
    sessionRevision: 0,
    checking: false,
    readOnly: false,
    tavernInstallationPackageIds: null,
    missingActualReason: 'pending-card-context',
  });
}

/**
 * An exact single-core card as the Worker projects it after import, with
 * Auto-resolve admitted: an installed release's historical relation (such as
 * a dependency on the character-injection component, now the character-pool
 * DLC) leaves the unchecked proposal invalid until the resolver reconciles it.
 */
function projectionAdmittingRepair(installed = false): WorkshopPreviewWorkerViewState['projection'] {
  const release = { version: '1.0.0', artifactSha256: 'a'.repeat(64), availability: 'available' as const };
  const actual = Object.freeze({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'exact' as const,
    coreVersion: '5.3.0',
    cardManifestHash: `sha256:${'e'.repeat(64)}`,
    closureStatus: 'complete' as const,
    core: Object.freeze({
      kind: 'core' as const,
      id: 'daoyuan.core' as const,
      version: '5.3.0',
      entries: Object.freeze([]),
      entryGroups: Object.freeze([]),
      diagnostics: Object.freeze([]),
    }),
    packages: installed ? [{
      kind: 'package' as const, id: 'dlc:daoyuan.installed', packageType: 'dlc' as const,
      installationOwnership: 'manual' as const, selectedRelease: release, observedReleases: [release], entries: [], diagnostics: [],
    }] : [],
    diagnostics: Object.freeze([]),
  }) satisfies LocalPreviewActualStateV1;
  const projection = createLocalPreviewProjectionV1({
    registryIndex: null,
    actual,
    proposalState: createLocalPreviewProposalStateV1(actual),
    closure: null,
    packageContent: new Map(),
    packageIntents: new Map(),
    sessionRevision: 1,
    checking: false,
    readOnly: false,
    tavernInstallationPackageIds: null,
    missingActualReason: 'pending-card-context',
  });
  return {
    ...projection,
    capabilities: { ...projection.capabilities, repair: true },
    graph: {
      ...projection.graph,
      verdict: {
        status: 'verdict',
        verdict: 'invalid',
        reason: null,
        diagnosticCodes: ['DEPENDENCY_MISSING'],
      },
    },
    overlay: {
      ...projection.overlay,
      state: 'blocked',
      items: [{
        code: 'DEPENDENCY_MISSING',
        severity: 'blocked',
        details: [],
        omittedDetailCount: 0,
        nodeIds: [],
        edgeIds: [],
        unresolvedRelationIds: [],
        explanations: [],
      }],
    },
  };
}

function viewState(
  overrides: ViewStateOverrides = {},
): WorkshopPreviewWorkerViewState {
  const {
    packageIntents = [],
    projection: overriddenProjection,
    ...stateOverrides
  } = overrides;
  if (packageIntents.length > 0 && overriddenProjection !== undefined) {
    throw new TypeError('Package intent fixtures already own their projection');
  }
  const projection = packageIntents.length > 0
    ? projectionWithPackageIntents(packageIntents)
    : overriddenProjection ?? createEmptyLocalPreviewProjectionV1();
  return previewViewStateSchema.parse({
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
    projection,
    ...stateOverrides,
  });
}

type WorkerListener = (event: MessageEvent<unknown>) => void;
type ErrorListener = (event: Event) => void;

function createFakeWorker() {
  const messages = new Set<WorkerListener>();
  const messageErrors = new Set<WorkerListener>();
  const errors = new Set<ErrorListener>();
  const requests: WorkshopPreviewWorkerRequest[] = [];
  const detailRequests: WorkshopLocalPreviewDetailRequest[] = [];
  const tavernApplyRequests: WorkshopTavernApplyWorkerRequest[] = [];
  const transferCounts: number[] = [];
  let terminated = false;

  const worker = {
    addEventListener(type: string, listener: WorkerListener | ErrorListener): void {
      if (type === 'message') messages.add(listener as WorkerListener);
      else if (type === 'messageerror') messageErrors.add(listener as WorkerListener);
      else if (type === 'error') errors.add(listener as ErrorListener);
    },
    removeEventListener(type: string, listener: WorkerListener | ErrorListener): void {
      if (type === 'message') messages.delete(listener as WorkerListener);
      else if (type === 'messageerror') messageErrors.delete(listener as WorkerListener);
      else if (type === 'error') errors.delete(listener as ErrorListener);
    },
    postMessage(message: unknown, transfer: readonly Transferable[] = []): void {
      transferCounts.push(transfer.length);
      const cloned = structuredClone(message, {
        transfer: [...transfer],
      });
      try {
        tavernApplyRequests.push(
          decodeWorkshopTavernApplyWorkerRequest(cloned),
        );
      } catch {
        try {
          detailRequests.push(decodeWorkshopLocalPreviewDetailRequest(cloned));
        } catch {
          requests.push(decodeWorkshopPreviewWorkerRequest(cloned));
        }
      }
    },
    terminate(): void {
      terminated = true;
    },
  } as unknown as WorkshopPreviewWorkerLike;

  return {
    worker,
    requests,
    detailRequests,
    tavernApplyRequests,
    transferCounts,
    isTerminated: () => terminated,
    emit(response: WorkshopPreviewWorkerResponse): void {
      const event = new MessageEvent('message', {
        data: encodeWorkshopPreviewWorkerResponse(response),
      });
      for (const listener of messages) listener(event);
    },
    emitDetail(response: WorkshopLocalPreviewDetailResponse): void {
      const event = new MessageEvent('message', {
        data: encodeWorkshopLocalPreviewDetailResponse(response),
      });
      for (const listener of messages) listener(event);
    },
    emitTavernApply(response: WorkshopTavernApplyWorkerResponse): void {
      const event = new MessageEvent('message', {
        data: encodeWorkshopTavernApplyWorkerResponse(response),
      });
      for (const listener of messages) listener(event);
    },
    emitInvalidMessage(): void {
      const event = new MessageEvent('message', { data: { schemaVersion: 99 } });
      for (const listener of messages) listener(event);
    },
    emitError(): void {
      const event = new Event('error');
      for (const listener of errors) listener(event);
    },
    emitMessageError(): void {
      const event = new MessageEvent('messageerror');
      for (const listener of messageErrors) listener(event);
    },
  };
}

function createLifecycleTarget() {
  const listeners = new Set<(event: PageTransitionEvent) => void>();
  const target: WorkshopPreviewLifecycleTarget = {
    addEventListener(_type, listener) {
      listeners.add(listener);
    },
    removeEventListener(_type, listener) {
      listeners.delete(listener);
    },
  };
  return {
    target,
    listenerCount: () => listeners.size,
    pageHide(persisted: boolean): void {
      const event = { persisted } as PageTransitionEvent;
      for (const listener of listeners) listener(event);
    },
  };
}

function responseFor(
  request: WorkshopPreviewWorkerRequest,
  state: WorkshopPreviewWorkerViewState = viewState(),
): WorkshopPreviewWorkerResponse {
  return {
    kind: 'state',
    sessionRevision: request.sessionRevision,
    actionId: request.actionId,
    state,
  };
}

/** The Worker's answer to its last request: a Registry it does not accept. */
function refuseRegistry(fake: ReturnType<typeof createFakeWorker>): void {
  const { sessionRevision, actionId } = fake.requests.at(-1)!;
  fake.emit({
    kind: 'error', sessionRevision, actionId,
    failure: { category: 'registry', code: 'REGISTRY_INVALID', stage: null },
  });
}

/** A session that builds a separate fake Worker each time it asks for one. */
function createSessionWithWorkers() {
  const workers: ReturnType<typeof createFakeWorker>[] = [];
  const session = new WorkshopPreviewSession({
    ...createSessionOptions(createFakeWorker()).options,
    lifecycleTarget: null,
    workerFactory: () => {
      const fake = createFakeWorker();
      workers.push(fake);
      return fake.worker;
    },
  });
  return { session, workers };
}

async function nextMicrotask(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function cardFile(bytes: Uint8Array<ArrayBuffer>): WorkshopPreviewCardFile {
  return { size: bytes.byteLength, arrayBuffer: async () => bytes.slice().buffer };
}

function createSessionOptions(fake: ReturnType<typeof createFakeWorker>) {
  const descriptorBytes = new Uint8Array([1, 2]);
  const indexBytes = new Uint8Array([3, 4]);
  return {
    descriptorBytes,
    indexBytes,
    options: {
      workerFactory: () => fake.worker,
      registryBytes: {
        loadForWorker: async () => ({
          descriptorBytes: Uint8Array.from(descriptorBytes),
          indexBytes: Uint8Array.from(indexBytes),
        }),
      },
      registryResources: {
        fetchReleaseDocuments: async () => [],
      },
      createActionId: (() => {
        let id = 0;
        return () => `client_action_${++id}`;
      })(),
    },
  } as const;
}

async function answerEmptyHydrationPlan(fake: ReturnType<typeof createFakeWorker>, index: number) {
  await vi.waitFor(() => expect(fake.requests[index]?.kind).toBe('prepare-actual-release-documents'));
  const { sessionRevision, actionId } = fake.requests[index]!;
  fake.emit({ kind: 'release-document-fetch-plan', sessionRevision, actionId, requestId: actionId, resources: [] });
  await vi.waitFor(() => expect(fake.requests[index + 1]?.kind).toBe('complete-actual-release-documents'));
}

async function startSession() {
  const fake = createFakeWorker();
  const fixture = createSessionOptions(fake);
  const session = new WorkshopPreviewSession({
    ...fixture.options,
    lifecycleTarget: null,
  });
  const start = session.start();
  await nextMicrotask();
  fake.emit(responseFor(fake.requests[0]!));
  await start;
  return { fake, session, fixture };
}

const runners: TestRunner[] = [];

afterEach(async () => {
  for (const test of runners.splice(0)) await test.dispose();
});

/** A virtual clock for one test; the test's end disposes it. */
function testRunner(): TestRunner {
  const test = makeTestRunner();
  runners.push(test);
  return test;
}

describe('Workshop preview client session', () => {
  it.each([false, true])('keeps published projection content through local transitions (expiry: %s)', async (expired) => {
    const fake = createFakeWorker();
    const { options } = createSessionOptions(fake);
    const session = new WorkshopPreviewSession({ ...options, lifecycleTarget: null });
    const initial = viewState({ projection: projectionAdmittingRepair() });
    const start = session.start();
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!, initial));
    const previous = await start;
    const savedPrevious = structuredClone(previous);

    const action = session.setPackageIntent('dlc:daoyuan.fixture', { operation: 'add-unlocked' });
    await nextMicrotask();
    const checking = session.getSnapshot();
    expect(checking.analysis.status).toBe('checking');
    expect(checking.projection).toEqual(initial.projection);
    expect(() => { checking.analysis.reason = 'checking'; }).toThrow(TypeError);
    const savedChecking = structuredClone(checking);
    const request = fake.requests.at(-1)!;
    const exception = new Error('Original Worker failure');
    fake.emit({
      kind: 'error',
      sessionRevision: request.sessionRevision,
      actionId: request.actionId,
      failure: expired
        ? { category: 'lifecycle', code: 'SNAPSHOT_EXPIRED', stage: null }
        : {
            category: 'action', code: 'PACKAGE_SELECTION_INVALID', stage: null,
            exception: projectWorkshopWorkerException(exception),
          },
    });
    await expect(action).rejects.toBeInstanceOf(WorkshopPreviewWorkerActionError);
    if (!expired) await expect(action).rejects.toMatchObject({
      cause: { name: 'Error', message: exception.message, stack: exception.stack },
      workload: {
        requestKind: 'set-package-intent',
        projectionAtFailure: {
          kind: initial.projection.kind,
          graphNodeCount: initial.projection.graph.nodes.length,
          graphEdgeCount: initial.projection.graph.edges.length,
          packageCount: initial.projection.packages.length,
        },
      },
    });
    const failed = session.getSnapshot();
    expect(failed.analysis.reason).toBe(expired ? 'snapshot-expired' : 'check-incomplete');
    expect(failed.readOnly).toBe(expired);
    expect(failed.projection).toEqual(initial.projection);
    expect(previous).toEqual(savedPrevious);
    expect(checking).toEqual(savedChecking);

    if (!expired) {
      const retry = session.setPackageIntent('dlc:daoyuan.fixture', { operation: 'add-unlocked' });
      await nextMicrotask();
      const updated = viewState({ packageIntents: [{
        packageId: 'dlc:daoyuan.fixture', operation: 'add-unlocked', version: null,
      }] });
      fake.emit(responseFor(fake.requests.at(-1)!, updated));
      await expect(retry).resolves.toEqual(updated);
      expect(session.getSnapshot().projection.packages).toEqual(updated.projection.packages);
      expect(failed.projection).toEqual(initial.projection);
    }
    session.dispose();
  });

  it('starts with a correlatable action in an HTTP frame without randomUUID', async () => {
    vi.stubGlobal('crypto', {
      getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto),
    });
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      createActionId: undefined,
      lifecycleTarget: null,
    });
    try {
      const start = session.start();
      await nextMicrotask();
      expect(fake.requests[0]?.kind).toBe('bootstrap-registry');
      fake.emit(responseFor(fake.requests[0]!));
      await expect(start).resolves.toBeDefined();
    } finally {
      session.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('dispatches the atomic reset action', async () => {
    const { fake, session } = await startSession();

    const reset = session.resetChanges();
    await vi.waitFor(() => expect(fake.requests[1]?.kind).toBe('reset-changes'));
    const resetState = viewState();
    fake.emit(responseFor(fake.requests[1]!, resetState));
    await expect(reset).resolves.toEqual(resetState);

  });

  it('dispatches an Entry Group batch as one direct switch action', async () => {
    const { fake, session } = await startSession();

    const action = {
      kind: 'apply-entry-group' as const,
      groupId: 'daoyuan.xuantian',
      action: 'restore-defaults' as const,
    };
    const applied = session.applyDirectSwitch(action);
    await vi.waitFor(() => {
      expect(fake.requests[1]).toMatchObject({ kind: 'apply-direct-switch', action });
    });
    fake.emit(responseFor(fake.requests[1]!));

    await expect(applied).resolves.toEqual(expect.any(Object));
    expect(fake.requests).toHaveLength(2);
  });

  it('dispatches replacement restores as one local action without resolving', async () => {
    const { fake, session } = await startSession();

    const targets = [
      { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.玄天界低阶随机npc注入' },
      { packageId: 'mod:daoyuan.archive', entryId: 'entry_018f0000-0000-7000-8000-000000000001' },
    ];
    const restored = session.restoreReplacementTargets(targets);
    await vi.waitFor(() => {
      expect(fake.requests[1]).toMatchObject({ kind: 'restore-replacement-targets', targets });
    });
    const restoredState = viewState();
    fake.emit(responseFor(fake.requests[1]!, restoredState));

    await expect(restored).resolves.toEqual(restoredState);
    expect(fake.requests).toHaveLength(2);
  });

  it('automatically verifies actual ReleaseDocuments after a local import', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const documentBytes = new Uint8Array([7, 8, 9]);
    const documentByteLength = documentBytes.byteLength;
    const fetchReleaseDocuments = vi.fn(async () => [documentBytes]);
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      registryResources: { fetchReleaseDocuments },
      lifecycleTarget: null,
    });
    const start = session.start();
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!));
    await start;

    const imported = session.importCardFile(cardFile(new Uint8Array([1, 2, 3])));
    await vi.waitFor(() => expect(fake.requests[1]?.kind).toBe('import-card'));
    fake.emit(responseFor(fake.requests[1]!));
    await vi.waitFor(() => {
      expect(fake.requests[2]?.kind).toBe('prepare-actual-release-documents');
    });
    const prepare = fake.requests[2]!;
    fake.emit({
      kind: 'release-document-fetch-plan',
      sessionRevision: prepare.sessionRevision,
      actionId: prepare.actionId,
      requestId: prepare.actionId,
      resources: [{
        url: 'https://workshop-content.example/release-document.json',
        byteLength: documentByteLength,
      }],
    });
    await vi.waitFor(() => {
      expect(fake.requests[3]?.kind).toBe('complete-actual-release-documents');
    });
    const hydratedState = viewState();
    fake.emit(responseFor(fake.requests[3]!, hydratedState));

    await expect(imported).resolves.toEqual(hydratedState);
    expect(fetchReleaseDocuments).toHaveBeenCalledWith(
      [{
        url: 'https://workshop-content.example/release-document.json',
        byteLength: documentByteLength,
      }],
      { signal: expect.any(AbortSignal) },
    );
    expect(documentBytes.byteLength).toBe(0);
  });

  it('reports a refused read as the client profile stop it measured', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const violation = { budget: 'releases', actual: 769, limit: 768 } as const;
    const session = new WorkshopPreviewSession({
      ...fixture.options, lifecycleTarget: null,
      registryResources: { fetchReleaseDocuments: async () => {
        throw new WorkshopPreviewReleaseDocumentReadError('size-limit-exceeded', { profileViolation: violation });
      } },
    });
    try {
      const started = session.start();
      await nextMicrotask();
      fake.emit(responseFor(fake.requests[0]!));
      await started;
      const imported = vi.fn();
      const outcome = session.importTavernSnapshot({
        snapshotId: 'snapshot_profile_limit',
        snapshotBytes: new Uint8Array([1]),
      }, imported).catch((error: unknown) => error);
      await vi.waitFor(() => expect(fake.requests[1]?.kind).toBe('import-tavern-snapshot'));
      expect(imported).not.toHaveBeenCalled();
      fake.emit(responseFor(fake.requests[1]!));
      await vi.waitFor(() => expect(
        fake.requests[2]?.kind,
      ).toBe('prepare-actual-release-documents'));
      // A slow or failed release download must not delay repaint of the verified chat.
      expect(imported).toHaveBeenCalledOnce();
      const request = fake.requests[2]!;
      fake.emit({ kind: 'release-document-fetch-plan', sessionRevision: request.sessionRevision,
        actionId: request.actionId, requestId: request.actionId, resources: [] });

      // The class is what the UI dispatches on: a measured limit has to arrive
      // as the same class the Worker gives one, or its copy never names it.
      await expect(outcome).resolves.toMatchObject({
        stage: 'release-document-load',
        cause: {
          failure: {
            category: 'action',
            code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
            diagnostic: {
              stage: 'release-document-load',
              code: 'RELEASE_DOCUMENT_LOAD_FAILED',
              profileViolation: violation,
            },
          },
        },
      });
    } finally {
      session.dispose();
    }
  });

  it.each(['release-document-load', 'automatic-check'] as const)('retains %s failures through automatic Tavern import', async (stage) => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const cause = new Error('private release download detail');
    const session = new WorkshopPreviewSession({
      ...fixture.options, lifecycleTarget: null,
      registryResources: { fetchReleaseDocuments: async () => {
        if (stage === 'release-document-load') throw cause;
        return [];
      } },
    });
    try {
      const started = session.start();
      await nextMicrotask();
      fake.emit(responseFor(fake.requests[0]!));
      await started;
      const outcome = session.importTavernSnapshot({ snapshotId: 'snapshot_import_failure', snapshotBytes: new Uint8Array([1]) })
        .catch((error: unknown) => error);
      await vi.waitFor(() => expect(fake.requests[1]?.kind).toBe('import-tavern-snapshot'));
      fake.emit(responseFor(fake.requests[1]!));
      await vi.waitFor(() => expect(fake.requests[2]?.kind).toBe('prepare-actual-release-documents'));
      const request = fake.requests[2]!;
      fake.emit({ kind: 'release-document-fetch-plan', sessionRevision: request.sessionRevision,
        actionId: request.actionId, requestId: request.actionId, resources: [] });
      if (stage === 'automatic-check') {
        await vi.waitFor(() => expect(fake.requests[3]?.kind).toBe('complete-actual-release-documents'));
        fake.emit(responseFor(fake.requests[3]!, viewState({
          card: { status: 'exact', coreVersion: '5.3.0' }, projection: projectionAdmittingRepair(),
        })));
        await vi.waitFor(() => expect(fake.requests[4]?.kind).toBe('repair'));
        const repair = fake.requests[4]!;
        fake.emit({ kind: 'error', sessionRevision: repair.sessionRevision, actionId: repair.actionId,
          failure: { category: 'internal', code: 'INTERNAL', stage: null,
            diagnostic: { stage, code: 'LOCAL_PREVIEW_PROJECTION_INVALID' } } });
      }
      const error = await outcome;
      expect(error).toBeInstanceOf(WorkshopPreviewImportError);
      expect(error).toMatchObject({ stage, cause: expect.any(WorkshopPreviewWorkerActionError) });
      if (stage === 'release-document-load') {
        expect(error).toMatchObject({ cause: { cause: { reason: 'request-failed', cause }, failure: {
          diagnostic: { stage, code: 'RELEASE_DOCUMENT_LOAD_FAILED' },
        } } });
      }
    } finally {
      session.dispose();
    }
  });

  it('reconciles staged package intent after the first card is hydrated', async () => {
    const { fake, session } = await startSession();

    const packageId = 'dlc:daoyuan.staged';
    const packageIntents = [{
      packageId,
      operation: 'add-unlocked' as const,
      version: null,
    }];
    const staged = session.setPackageIntent(packageId, {
      operation: 'add-unlocked',
    });
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[1]!, viewState({ packageIntents })));
    await staged;

    const card = {
      status: 'exact' as const,
      coreVersion: '5.2.0',
    };
    const imported = session.importCardFile(cardFile(new Uint8Array([1])));
    await vi.waitFor(() => expect(fake.requests[2]?.kind).toBe('import-card'));
    fake.emit(responseFor(fake.requests[2]!, viewState({ card, packageIntents })));
    await answerEmptyHydrationPlan(fake, 3);
    fake.emit(responseFor(fake.requests[4]!, viewState({ card, packageIntents })));
    await vi.waitFor(() => expect(fake.requests[5]?.kind).toBe('repair'));
    const repair = fake.requests[5]!;
    const reconciled = viewState({
      card,
      packageIntents,
    });
    fake.emit(responseFor(repair, reconciled));

    await expect(imported).resolves.toEqual(reconciled);
  });

  it.each([
    {
      reason: 'a historical relation admits Auto-resolve',
      state: () => viewState({ card: { status: 'exact', coreVersion: '5.3.0' }, projection: projectionAdmittingRepair() }),
    },
    {
      reason: 'all built-ins were removed and injection needs evaluation',
      state: () => viewState({ card: {
        status: 'exact', coreVersion: '5.7.0',
        bundleControls: {
          directoryChanged: true, directDirectory: false,
          bundles: [{ packageId: 'dlc:daoyuan.example', displayName: 'Example', installed: false, entries: [] }],
        },
      } }),
    },
  ])('reconciles after import when $reason', async ({ state }) => {
    const { fake, session } = await startSession();
    const reset = state();
    const imported = session.importCardFile(cardFile(new Uint8Array([1])));
    await vi.waitFor(() => expect(fake.requests[1]?.kind).toBe('import-card'));
    fake.emit(responseFor(fake.requests[1]!, reset));
    await answerEmptyHydrationPlan(fake, 2);
    fake.emit(responseFor(fake.requests[3]!, reset));
    await vi.waitFor(() => expect(fake.requests[4]?.kind).toBe('repair'));
    fake.emit(responseFor(fake.requests[4]!, reset));
    await expect(imported).resolves.toEqual(reset);
  });

  it('leaves a conflicting installed release and its native DLC switches for explicit repair', async () => {
    const { fake, session } = await startSession();
    const state = viewState({
      card: { status: 'exact', coreVersion: '5.6.0', bundleControls: {
        directoryChanged: false, directDirectory: false,
        bundles: [{ packageId: 'dlc:daoyuan.mvu_statusbar', displayName: 'MVU', installed: true, entries: [] }],
      } },
      projection: projectionAdmittingRepair(true),
    });
    const imported = session.importCardFile(cardFile(new Uint8Array([1])));
    await vi.waitFor(() => expect(fake.requests[1]?.kind).toBe('import-card'));
    fake.emit(responseFor(fake.requests[1]!, state));
    await answerEmptyHydrationPlan(fake, 2);
    fake.emit(responseFor(fake.requests[3]!, state));
    await expect(imported).resolves.toEqual(state);
    expect(fake.requests.map(request => request.kind)).not.toContain('repair');
  });

  it('does not run the automatic check after importing an unsupported card', async () => {
    const { fake, session } = await startSession();

    const card = {
      status: 'unsupported-card' as const,
      coreVersion: '5.3.0',
    };
    const imported = session.importCardFile(cardFile(new Uint8Array([1])));
    await vi.waitFor(() => expect(fake.requests[1]?.kind).toBe('import-card'));
    fake.emit(responseFor(fake.requests[1]!, viewState({ card })));
    await answerEmptyHydrationPlan(fake, 2);
    const hydrated = viewState({
      card,
      projection: projectionAdmittingRepair(),
    });
    fake.emit(responseFor(fake.requests[3]!, hydrated));

    await expect(imported).resolves.toEqual(hydrated);
    expect(fake.requests).toHaveLength(4);
  });

  it('loads only request-bound local node details from the shared Worker', async () => {
    const { fake, session } = await startSession();

    const packageId = 'dlc:daoyuan.local_detail';
    const detail = session.loadLocalPreviewNodeDetail({
      nodeKind: 'package',
      ownerId: packageId,
    });
    await vi.waitFor(() => expect(fake.detailRequests).toHaveLength(1));
    const request = fake.detailRequests[0]!;
    expect(request).toMatchObject({
      channel: 'local-preview-detail',
      kind: 'node',
      nodeKind: 'package',
      ownerId: packageId,
      sessionRevision: session.getRevision(),
    });
    fake.emitDetail({
      channel: 'local-preview-detail',
      requestId: request.requestId,
      sessionRevision: request.sessionRevision,
      status: 'success',
      result: {
        kind: 'node',
        node: {
          nodeId: `package:${packageId}`,
          kind: 'package',
          ownerId: packageId,
          label: { kind: 'named', name: '本地详情' },
          packageType: 'dlc',
          versions: { installed: '1.0.0', next: '1.0.0' },
          membership: { installed: true, next: true },
          hardPinned: false,
          hardExcluded: false,
          canPinVersion: true,
          canChangeMembership: true,
          required: false,
          runtimeStatus: { installed: 'enabled', next: 'enabled' },
          editable: false,
          canResetSwitchDefaults: false,
          canRestoreAllOriginal: false,
          notice: null,
          entries: [],
          entryGroups: [],
          patches: [],
        },
      },
    });

    await expect(detail).resolves.toMatchObject({
      ownerId: packageId,
      label: { kind: 'named', name: '本地详情' },
    });
  });

  it('survives StrictMode effect replay and disposes after a genuine unmount', async () => {
    const fake = createFakeWorker();
    const lifecycle = createLifecycleTarget();
    const fixture = createSessionOptions(fake);
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      lifecycleTarget: lifecycle.target,
    });

    const firstCleanup = session.connect();
    expect(lifecycle.listenerCount()).toBe(1);
    firstCleanup();
    const replayCleanup = session.connect();
    await nextMicrotask();
    expect(lifecycle.listenerCount()).toBe(1);
    expect(fake.isTerminated()).toBe(false);

    const start = session.start();
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!));
    await expect(start).resolves.toEqual(expect.any(Object));

    replayCleanup();
    await nextMicrotask();
    expect(fake.isTerminated()).toBe(true);
    expect(lifecycle.listenerCount()).toBe(0);
    expect(session.getSnapshot().analysis.reason).toBe('ended-reload-required');
  });

  it('is lazy, transfers defensive public bytes, and ends for both pagehide modes', async () => {
    for (const persisted of [false, true]) {
      const fake = createFakeWorker();
      const lifecycle = createLifecycleTarget();
      const fixture = createSessionOptions(fake);
      const workerFactory = vi.fn(fixture.options.workerFactory);
      const session = new WorkshopPreviewSession({
        ...fixture.options,
        workerFactory,
        lifecycleTarget: lifecycle.target,
      });

      expect(workerFactory).not.toHaveBeenCalled();
      expect(lifecycle.listenerCount()).toBe(0);
      const start = session.start();
      await nextMicrotask();
      expect(workerFactory).toHaveBeenCalledTimes(1);
      expect(lifecycle.listenerCount()).toBe(1);
      expect(fake.transferCounts).toEqual([2]);
      expect(fixture.descriptorBytes).toEqual(new Uint8Array([1, 2]));
      expect(fixture.indexBytes).toEqual(new Uint8Array([3, 4]));

      fake.emit(responseFor(fake.requests[0]!));
      await start;
      lifecycle.pageHide(persisted);

      expect(fake.isTerminated()).toBe(true);
      expect(lifecycle.listenerCount()).toBe(0);
      expect(session.getSnapshot()).toEqual(expect.objectContaining({
        readOnly: true,
        analysis: expect.objectContaining({ reason: 'ended-reload-required' }),
        card: null,
      }));
      await expect(session.start()).rejects.toBeInstanceOf(
        WorkshopPreviewSessionTerminatedError,
      );
    }
  });

  it('clears a rejected start so the same session can retry', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const registryLoad = vi.fn()
      .mockRejectedValueOnce(new Error('temporary Registry failure'))
      .mockResolvedValue({
        descriptorBytes: fixture.descriptorBytes,
        indexBytes: fixture.indexBytes,
      });
    const workerFactory = vi.fn(() => fake.worker);
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      workerFactory,
      registryBytes: { loadForWorker: registryLoad },
      lifecycleTarget: null,
    });

    await expect(session.start()).rejects.toBeInstanceOf(
      WorkshopPreviewBootstrapError,
    );
    const retry = session.start();
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!));

    await expect(retry).resolves.toEqual(expect.any(Object));
    expect(workerFactory).toHaveBeenCalledTimes(1);
    expect(registryLoad).toHaveBeenCalledTimes(2);
    expect(fake.requests).toHaveLength(1);
  });

  it('starts again in a new Worker after one refuses the Registry', async () => {
    const { session, workers } = createSessionWithWorkers();
    const refused = session.start();
    await vi.waitFor(() => expect(workers[0]?.requests).toHaveLength(1));
    refuseRegistry(workers[0]!);
    await expect(refused).rejects.toMatchObject({ workerFailure: { code: 'REGISTRY_INVALID' } });

    const retry = session.start();
    await vi.waitFor(() => expect(workers[1]?.requests).toHaveLength(1));
    workers[1]!.emit(responseFor(workers[1]!.requests[0]!));

    await retry;
    expect(session.hasRegistrySnapshot()).toBe(true);
    expect(workers[0]!.isTerminated()).toBe(true);
  });

  it('keeps the Worker that holds an imported card when it refuses the Registry', async () => {
    const card = { status: 'generic', coreVersion: null } as const;
    const { session, workers } = createSessionWithWorkers();
    const imported = session.importCardFile(cardFile(new Uint8Array([1, 2, 3])));
    await vi.waitFor(() => expect(workers[0]?.requests).toHaveLength(1));
    refuseRegistry(workers[0]!);
    await vi.waitFor(() => expect(workers.at(-1)!.requests.at(-1)?.kind).toBe('import-card'));
    const holder = workers.at(-1)!;
    holder.emit(responseFor(holder.requests.at(-1)!, viewState({ card })));
    await imported;

    const refused = session.start();
    await vi.waitFor(() => expect(holder.requests.at(-1)?.kind).toBe('bootstrap-registry'));
    refuseRegistry(holder);

    await expect(refused).rejects.toMatchObject({ workerFailure: { code: 'REGISTRY_INVALID' } });
    expect(holder.isTerminated()).toBe(false);
    expect(session.getSnapshot().card).toEqual(card);
  });

  it('reports Worker construction with a fixed privacy-safe bootstrap stage', async () => {
    const privateDetail = 'file:///private/build/root?token=must-not-leak';
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      lifecycleTarget: null,
      workerFactory: () => {
        throw new DOMException(privateDetail, 'SecurityError');
      },
    });

    const error = await session.start().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(WorkshopPreviewBootstrapError);
    expect(error).toMatchObject({
      code: 'WORKER_CONSTRUCTION_FAILED',
      stage: 'worker-construction',
      retryable: true,
    });
    expect(String(error)).not.toContain(privateDetail);
  });

  it.each([
    [
      'expired snapshot',
      new RegistrySnapshotFreshnessError('REGISTRY_SNAPSHOT_EXPIRED'),
      'SNAPSHOT_EXPIRED',
      'DESCRIPTOR_EXPIRED',
    ],
    [
      'not-yet-valid snapshot',
      new RegistrySnapshotFreshnessError('REGISTRY_SNAPSHOT_NOT_YET_VALID'),
      'REGISTRY_INVALID',
      'DESCRIPTOR_NOT_YET_VALID',
    ],
    [
      'integrity failure',
      new WorkshopRegistrySnapshotUnavailableError('INDEX_INTEGRITY_INVALID'),
      'REGISTRY_INVALID',
      'INDEX_INTEGRITY_INVALID',
    ],
    [
      'unknown bootstrap failure',
      new Error('private-generation-and-hash-must-not-leak'),
      'REGISTRY_INVALID',
      'UNKNOWN',
    ],
  ] as const)(
    'maps an %s to the narrow public Worker code',
    async (_label, bootstrapError, expectedCode, expectedReason) => {
      const fake = createFakeWorker();
      const fixture = createSessionOptions(fake);
      const session = new WorkshopPreviewSession({
        ...fixture.options,
        lifecycleTarget: null,
        registryBytes: {
          loadForWorker: async () => {
            throw bootstrapError;
          },
        },
      });

      const error = await session.start().catch((reason: unknown) => reason);

      expect(error).toBeInstanceOf(WorkshopPreviewBootstrapError);
      expect(error).toMatchObject({
        code: 'REGISTRY_LOAD_FAILED',
        stage: 'registry-load',
        retryable: true,
        workerFailure: expect.objectContaining({ code: expectedCode }),
        registryFailureReason: expectedReason,
      });
      expect((error as Error).message).not.toContain(bootstrapError.message);
      expect(fake.requests).toHaveLength(0);
      session.dispose();
    },
  );

  it('retains the Registry HTTP report identity through startup wrapping', async () => {
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    const fake = createFakeWorker();
    const session = new WorkshopPreviewSession({
      ...createSessionOptions(fake).options,
      lifecycleTarget: null,
      registryBytes: { loadForWorker: async () => {
        throw new WorkshopRegistrySnapshotUnavailableError('DESCRIPTOR_SOURCE_UNAVAILABLE', { failureId });
      } },
    });
    await expect(session.start()).rejects.toMatchObject({
      stage: 'registry-load', failureId, reportedByServer: true,
    });
    expect(fake.requests).toHaveLength(0);
    session.dispose();
  });

  it('has a Registry snapshot only after bootstrap commits', async () => {
    const fake = createFakeWorker();
    const session = new WorkshopPreviewSession({
      ...createSessionOptions(fake).options,
      lifecycleTarget: null,
    });
    const observed: boolean[] = [];
    const unsubscribe = session.subscribe(() => {
      observed.push(session.hasRegistrySnapshot());
    });

    const start = session.start();
    await nextMicrotask();
    expect(session.hasRegistrySnapshot()).toBe(false);

    fake.emit(responseFor(fake.requests[0]!));
    await expect(start).resolves.toEqual(expect.any(Object));
    expect(session.hasRegistrySnapshot()).toBe(true);
    expect(observed.at(-1)).toBe(true);

    session.dispose();
    expect(session.hasRegistrySnapshot()).toBe(false);
    expect(observed.at(-1)).toBe(false);
    unsubscribe();
  });


  it('keeps the rejected subject and evidence of an apply plan, and none an older reply lacked', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const session = new WorkshopPreviewSession({ ...fixture.options, lifecycleTarget: null });
    const start = session.start();
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!));
    await start;
    const evidence: WorkshopTavernApplyPlanFailureEvidenceV1 = {
      kind: 'input-unavailable',
      missing: ['package-body-state'],
      capture: { snapshotId: 'snapshot-test', installation: null },
    };

    const rejected = session.createTavernApplyPlan('snapshot-test').catch((error: unknown) => error);
    await vi.waitFor(() => expect(fake.tavernApplyRequests).toHaveLength(1));
    const request = fake.tavernApplyRequests[0]!;
    fake.emitTavernApply({
      source: request.source, type: 'error', requestId: request.requestId,
      sessionRevision: request.sessionRevision, code: 'plan-invalid',
      reason: 'package-body-state-unavailable',
      subject: { packageId: 'dlc:daoyuan.subject', entryId: null },
      evidence,
    });
    expect(await rejected).toMatchObject({
      workerReason: 'package-body-state-unavailable',
      subject: { packageId: 'dlc:daoyuan.subject', entryId: null },
      evidence,
    });

    const historical = session.createTavernApplyPlan('snapshot-test').catch((error: unknown) => error);
    await vi.waitFor(() => expect(fake.tavernApplyRequests).toHaveLength(2));
    const second = fake.tavernApplyRequests[1]!;
    fake.emitTavernApply({
      source: second.source, type: 'error', requestId: second.requestId,
      sessionRevision: second.sessionRevision, code: 'plan-invalid',
      reason: 'preserved-regex-id-mismatch',
    });
    const failure = await historical;
    expect(failure).toBeInstanceOf(WorkshopTavernApplyPlanError);
    expect(failure).toMatchObject({ subject: null, evidence: null });
  });

  it('keeps one pinned Registry proof reusable across consecutive apply plans', async () => {
    const { fake, session, fixture } = await startSession();

    fixture.descriptorBytes.fill(90);
    fixture.indexBytes.fill(91);

    const firstPending = session.createTavernApplyPlan('snapshot-test');
    await vi.waitFor(() => expect(fake.tavernApplyRequests).toHaveLength(1));
    fake.emitTavernApply(tavernApplyResponseFor(fake.tavernApplyRequests[0]!));
    const first = (await firstPending).copyRegistrySnapshot();

    expect(first).toEqual({
      descriptorBytes: new Uint8Array([1, 2]),
      indexBytes: new Uint8Array([3, 4]),
    });
    first.descriptorBytes.fill(92);
    first.indexBytes.fill(93);

    const secondPending = session.createTavernApplyPlan('snapshot-test');
    await vi.waitFor(() => expect(fake.tavernApplyRequests).toHaveLength(2));
    fake.emitTavernApply(tavernApplyResponseFor(fake.tavernApplyRequests[1]!));
    const second = (await secondPending).copyRegistrySnapshot();

    expect(second).toEqual({
      descriptorBytes: new Uint8Array([1, 2]),
      indexBytes: new Uint8Array([3, 4]),
    });
    expect(second.descriptorBytes).not.toBe(
      first.descriptorBytes,
    );
    expect(second.indexBytes).not.toBe(
      first.indexBytes,
    );
  });

  it('does not publish a Registry snapshot for failed or stale bootstrap actions', async () => {
    for (const outcome of ['error', 'stale'] as const) {
      const fake = createFakeWorker();
      const fixture = createSessionOptions(fake);
      const session = new WorkshopPreviewSession({
        ...fixture.options,
        lifecycleTarget: null,
        registryBytes: {
          loadForWorker: async () => ({
            descriptorBytes: fixture.descriptorBytes,
            indexBytes: fixture.indexBytes,
          }),
        },
      });
      const start = session.start();
      await nextMicrotask();
      const bootstrap = fake.requests[0]!;
      fake.emit(outcome === 'error'
        ? {
          kind: 'error',
          sessionRevision: bootstrap.sessionRevision,
          actionId: bootstrap.actionId,
          failure: {
            category: 'registry',
            code: 'REGISTRY_INVALID',
            stage: null,
          },
        }
        : {
          kind: 'stale',
          sessionRevision: bootstrap.sessionRevision,
          actionId: bootstrap.actionId,
        });

      if (outcome === 'error') {
        await expect(start).rejects.toBeInstanceOf(
          WorkshopPreviewBootstrapError,
        );
        await expect(start).rejects.toMatchObject({
          cause: { workload: { requestKind: 'bootstrap-registry', inputBytes: 4 } },
        });
      } else {
        await expect(start).rejects.toBeInstanceOf(
          WorkshopPreviewActionSupersededError,
        );
      }
      expect(session.hasRegistrySnapshot()).toBe(false);
      session.dispose();
    }
  });

  it('rejects superseded actions and drops their delayed Worker results', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const session = new WorkshopPreviewSession({ ...fixture.options, lifecycleTarget: null });
    const start = session.start();
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!));
    await start;

    const first = session.setPackageIntent(
      'dlc:daoyuan.alpha',
      { operation: 'add-unlocked' },
    );
    await nextMicrotask();
    const firstRequest = fake.requests[1]!;
    const second = session.setPackageIntent(
      'dlc:daoyuan.beta',
      { operation: 'add-unlocked' },
    );
    await expect(first).rejects.toBeInstanceOf(WorkshopPreviewActionSupersededError);
    await nextMicrotask();
    const secondRequest = fake.requests[2]!;

    fake.emit(responseFor(firstRequest, viewState({
      packageIntents: [{
        packageId: 'dlc:daoyuan.alpha',
        operation: 'add-unlocked',
        version: null,
      }],
    })));
    expect(session.getSnapshot().projection.packages).toEqual([]);
    fake.emit(responseFor(secondRequest, viewState({
      packageIntents: [{
        packageId: 'dlc:daoyuan.beta',
        operation: 'add-unlocked',
        version: null,
      }],
    })));

    await expect(second).resolves.toEqual(expect.objectContaining({
      projection: expect.objectContaining({
        packages: [expect.objectContaining({
          packageId: 'dlc:daoyuan.beta',
        })],
      }),
    }));
  });

  it('starts a check from the state the Worker committed for a superseded action', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const session = new WorkshopPreviewSession({ ...fixture.options, lifecycleTarget: null });
    const start = session.start();
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!));
    await start;
    const beta = { packageId: 'dlc:daoyuan.beta', operation: 'add-unlocked', version: null } as const;

    const first = session.setPackageIntent(beta.packageId, { operation: 'add-unlocked' });
    await nextMicrotask();
    const second = session.setPackageIntent('dlc:daoyuan.alpha', { operation: 'add-unlocked' });
    await expect(first).rejects.toBeInstanceOf(WorkshopPreviewActionSupersededError);
    await nextMicrotask();
    const [, firstRequest, secondRequest] = fake.requests;

    fake.emit(responseFor(firstRequest!, viewState({ undoDepth: 1, packageIntents: [beta] })));
    expect(session.getSnapshot()).toMatchObject({ undoDepth: 0, projection: { packages: [] } });

    const { projection: _projection, ...header } = viewState({ undoDepth: 1 });
    fake.emit({
      kind: 'progress',
      sessionRevision: secondRequest!.sessionRevision,
      actionId: secondRequest!.actionId,
      state: { ...header, analysis: { status: 'checking', verdict: null, reason: 'checking' } },
    });
    const committed = { undoDepth: 1, projection: { packages: [{ packageId: beta.packageId }] } };
    expect(session.getSnapshot()).toMatchObject({ ...committed, analysis: { status: 'checking' } });

    fake.emit({
      kind: 'error',
      sessionRevision: secondRequest!.sessionRevision,
      actionId: secondRequest!.actionId,
      failure: { category: 'action', code: 'PACKAGE_SELECTION_INVALID', stage: null },
    });
    await expect(second).rejects.toBeInstanceOf(WorkshopPreviewWorkerActionError);
    expect(session.getSnapshot()).toMatchObject({ ...committed, analysis: { reason: 'check-incomplete' } });
  });

  it('shows one projection until the Worker sends another', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const session = new WorkshopPreviewSession({ ...fixture.options, lifecycleTarget: null });
    const start = session.start();
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!));
    await start;
    const { projection } = session.getSnapshot();

    const action = session.setPackageIntent('dlc:daoyuan.alpha', { operation: 'add-unlocked' });
    await nextMicrotask();
    const request = fake.requests[1]!;
    const { projection: _projection, ...header } = viewState();
    fake.emit({ kind: 'progress', sessionRevision: request.sessionRevision, actionId: request.actionId, state: header });
    expect(session.getSnapshot().projection).toBe(projection);
    fake.emit(responseFor(request));
    await action;
    expect(session.getSnapshot().projection).not.toBe(projection);
  });

  it('continues with generic local preview when Registry loading fails', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      lifecycleTarget: null,
      registryBytes: {
        loadForWorker: async () => {
          throw new Error('network detail must stay private');
        },
      },
    });

    const imported = session.importCardFile(cardFile(new Uint8Array([1, 2, 3])));
    await nextMicrotask();
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]?.kind).toBe('import-card');
    expect(fake.transferCounts).toEqual([1]);
    const genericState = viewState({
      analysis: {
        status: 'no-verdict',
        verdict: null,
        reason: 'check-incomplete',
      },
      card: {
        status: 'generic',
        coreVersion: null,
      },
    });
    fake.emit(responseFor(fake.requests[0]!, genericState));

    await expect(imported).resolves.toEqual(genericState);
  });

  it('fetches ReleaseDocuments only through a solver-issued one-use plan', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const releaseBytes = new Uint8Array([5, 6, 7]);
    const releaseByteLength = releaseBytes.byteLength;
    const fetchReleaseDocuments = vi.fn(async () => [releaseBytes]);
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      lifecycleTarget: null,
      registryResources: { fetchReleaseDocuments },
    });
    const start = session.start();
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!));
    await start;

    const action = session.setPackageIntent(
      'dlc:daoyuan.resolved',
      { operation: 'add-unlocked' },
    );
    await nextMicrotask();
    const resolveRequest = fake.requests[1]!;
    expect(resolveRequest.kind).toBe('set-package-intent');
    fake.emit({
      kind: 'release-document-fetch-plan',
      sessionRevision: resolveRequest.sessionRevision,
      actionId: resolveRequest.actionId,
      requestId: resolveRequest.actionId,
      resources: [{
        url: 'https://workshop-content.example/resolved/release-document.json',
        byteLength: releaseByteLength,
      }],
    });

    await vi.waitFor(() => {
      expect(fake.requests[2]?.kind).toBe('complete-release-documents');
    });
    const complete = fake.requests[2]!;
    expect(complete).toMatchObject({
      kind: 'complete-release-documents',
      requestId: resolveRequest.actionId,
    });
    if (complete.kind !== 'complete-release-documents') {
      throw new TypeError('Expected proposal closure completion');
    }
    expect(fetchReleaseDocuments).toHaveBeenCalledWith(
      [{
        url: 'https://workshop-content.example/resolved/release-document.json',
        byteLength: releaseByteLength,
      }],
      { signal: expect.any(AbortSignal) },
    );
    expect([...complete.documents[0]!.bytes]).toEqual([5, 6, 7]);
    expect(releaseBytes.byteLength).toBe(0);
    expect(complete).not.toHaveProperty('packageId');
    expect(fake.transferCounts).toEqual([2, 0, 1]);
    const committed = viewState({
      packageIntents: [{
        packageId: 'dlc:daoyuan.resolved',
        operation: 'add-unlocked',
        version: null,
      }],
    });
    fake.emit(responseFor(complete, committed));

    await expect(action).resolves.toEqual(committed);
    expect(fetchReleaseDocuments).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => Promise<readonly Uint8Array[]>]>([
    ['request-failed', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['request-timeout', () => Promise.reject(new WorkshopPreviewReleaseDocumentReadError('request-timeout'))],
    ['count-mismatch', () => Promise.resolve([])],
    ['byte-length-mismatch', () => Promise.resolve([new Uint8Array(11)])],
  ])('names a document batch that ended as %s, whether the plan needs it or not', async (reason, fetchReleaseDocuments) => {
    const fake = createFakeWorker();
    const session = new WorkshopPreviewSession({
      ...createSessionOptions(fake).options, lifecycleTarget: null,
      registryResources: { fetchReleaseDocuments },
    });
    const start = session.start();
    await vi.waitFor(() => expect(fake.requests[0]?.kind).toBe('bootstrap-registry'));
    fake.emit(responseFor(fake.requests[0]!));
    await start;
    const repair = async (index: number, optionalPool?: true) => {
      const action = session.repair();
      await vi.waitFor(() => expect(fake.requests[index]?.kind).toBe('repair'));
      const { sessionRevision, actionId } = fake.requests[index]!;
      fake.emit({
        kind: 'release-document-fetch-plan', sessionRevision, actionId, requestId: actionId, optionalPool,
        resources: [{ url: 'https://workshop-content.example/pool/release-document.json', byteLength: 12 }],
      });
      return { action, actionId };
    };

    // The Worker keeps the first proposal and learns why the optional part is missing.
    const optional = await repair(1, true);
    await vi.waitFor(() => expect(fake.requests[2]).toMatchObject({
      kind: 'release-document-load-failed', requestId: optional.actionId, reason,
    }));
    fake.emit(responseFor(fake.requests[2]!, { ...viewState(), poolPlan: 'static' }));
    await expect(optional.action).resolves.toMatchObject({ poolPlan: 'static' });

    const required = await repair(3);
    await expect(required.action).rejects.toMatchObject({
      code: 'RELEASE_DOCUMENT_LOAD_FAILED', reason, stage: 'release-document-load', cause: { reason },
      failure: { code: 'RELEASE_DOCUMENT_CLOSURE_INVALID' },
    });
    expect(session.getSnapshot().analysis.reason).toBe('check-incomplete');
    session.dispose();
  });

  it('does not let an aborted ReleaseDocument fetch supersede a newer action', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    let resolveFetch!: (bytes: readonly Uint8Array[]) => void;
    const fetchReleaseDocuments = vi.fn(() => new Promise<readonly Uint8Array[]>(
      (resolve) => {
        resolveFetch = resolve;
      },
    ));
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      lifecycleTarget: null,
      registryResources: { fetchReleaseDocuments },
    });
    const start = session.start();
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!));
    await start;

    const hydrate = session.setPackageIntent(
      'dlc:daoyuan.fixture',
      { operation: 'add-unlocked' },
    );
    await nextMicrotask();
    const prepare = fake.requests[1]!;
    fake.emit({
      kind: 'release-document-fetch-plan',
      sessionRevision: prepare.sessionRevision,
      actionId: prepare.actionId,
      requestId: prepare.actionId,
      resources: [{
        url: 'https://workshop-content.example/release-document.json',
        byteLength: 4,
      }],
    });
    await nextMicrotask();

    const newerAction = session.setPackageIntent(
      'dlc:daoyuan.newer',
      { operation: 'add-unlocked' },
    );
    await nextMicrotask();
    const newerRequest = fake.requests[2]!;
    resolveFetch([new Uint8Array([1, 2, 3, 4])]);
    await expect(hydrate).rejects.toBeInstanceOf(
      WorkshopPreviewActionSupersededError,
    );
    expect(fake.requests).toHaveLength(3);

    fake.emit(responseFor(newerRequest, viewState({
      packageIntents: [{
        packageId: 'dlc:daoyuan.newer',
        operation: 'add-unlocked',
        version: null,
      }],
    })));
    await expect(newerAction).resolves.toEqual(expect.objectContaining({
      projection: expect.objectContaining({
        packages: [expect.objectContaining({ packageId: 'dlc:daoyuan.newer' })],
      }),
    }));
  });

  it('aborts the shared resource signal when a ReleaseDocument fetch fails', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const observedSignals: AbortSignal[] = [];
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      lifecycleTarget: null,
      registryResources: {
        fetchReleaseDocuments: async (_resources, { signal }) => {
          observedSignals.push(signal);
          throw new Error('one resource failed');
        },
      },
    });
    const start = session.start();
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!));
    await start;

    const hydrate = session.setPackageIntent(
      'dlc:daoyuan.fixture',
      { operation: 'add-unlocked' },
    );
    await nextMicrotask();
    const prepare = fake.requests[1]!;
    fake.emit({
      kind: 'release-document-fetch-plan',
      sessionRevision: prepare.sessionRevision,
      actionId: prepare.actionId,
      requestId: prepare.actionId,
      resources: [{
        url: 'https://workshop-content.example/release-document.json',
        byteLength: 4,
      }],
    });

    await expect(hydrate).rejects.toBeInstanceOf(
      WorkshopPreviewWorkerActionError,
    );
    expect(observedSignals[0]?.aborted).toBe(true);
    expect(session.getSnapshot().analysis.reason).toBe('check-incomplete');
  });

  it('aborts a document batch after ninety seconds', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const test = testRunner();
    const cancelled = vi.fn();
    const fetching = vi.fn();
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      lifecycleTarget: null,
      runner: test.runner,
      registryResources: {
        fetchReleaseDocuments: (_resources, { signal }) => {
          fetching();
          return new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              cancelled();
              reject(signal.reason);
            }, { once: true });
          });
        },
      },
    });
    const start = session.start();
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!));
    await start;

    const hydrate = session.setPackageIntent(
      'dlc:daoyuan.fixture',
      { operation: 'add-unlocked' },
    );
    await nextMicrotask();
    const prepare = fake.requests[1]!;
    try {
      fake.emit({
        kind: 'release-document-fetch-plan',
        sessionRevision: prepare.sessionRevision,
        actionId: prepare.actionId,
        requestId: prepare.actionId,
        resources: [{
          url: 'https://workshop-content.example/release-document.json',
          byteLength: 4,
        }],
      });
      const outcome = expect(hydrate).rejects.toMatchObject({
        cause: { reason: 'batch-timeout' },
        failure: { code: 'RELEASE_DOCUMENT_CLOSURE_INVALID', reason: 'batch-timeout' },
      });
      // The deadline is armed before the batch starts.
      await vi.waitFor(() => expect(fetching).toHaveBeenCalledOnce());
      await test.advance(89_999);
      expect(cancelled).not.toHaveBeenCalled();
      await test.advance(1);
      await outcome;
      expect(cancelled).toHaveBeenCalledOnce();
      expect(session.getSnapshot().analysis.reason).toBe('check-incomplete');
    } finally {
      session.dispose();
    }
  });

  it('finishes queued document reads when the batch takes more than thirty seconds', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const test = testRunner();
    let reads = 0;
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      lifecycleTarget: null,
      runner: test.runner,
      registryResources: createWorkshopPreviewRegistryResourceBytesPort({
        assertResource: (resource) => resource,
        // Each read takes twenty seconds on the test's clock.
        readBytes: async (_resource, { signal }) => {
          reads += 1;
          await runPromise(Effect.sleep(20_000), { runner: test.runner, signal });
          return new Uint8Array([1]);
        },
      }, { runner: test.runner }),
    });
    const started = session.start();
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!));
    await started;
    const resolving = session.setPackageIntent('dlc:daoyuan.fixture', { operation: 'add-unlocked' });
    await vi.waitFor(() => expect(fake.requests[1]?.kind).toBe('set-package-intent'));
    const request = fake.requests[1]!;

    try {
      fake.emit({
        kind: 'release-document-fetch-plan',
        sessionRevision: request.sessionRevision,
        actionId: request.actionId,
        requestId: request.actionId,
        resources: Array.from({ length: 12 }, (_, index) => ({
          url: `https://content.example/${index}.json`, byteLength: 1,
        })),
      });
      // Six reads run at a time; the queued six start as the first ones finish.
      await vi.waitFor(() => expect(reads).toBe(6));
      await test.advance(20_000);
      await vi.waitFor(() => expect(reads).toBe(12));
      await test.advance(20_000);
      await vi.waitFor(() => expect(fake.requests[2]?.kind).toBe('complete-release-documents'));
      fake.emit(responseFor(fake.requests[2]!));
      await resolving;
    } finally {
      session.dispose();
    }
  });

  it('rejects closure bytes that arrive after the fetch deadline', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const test = testRunner();
    let resolveFetch: ((documents: readonly Uint8Array[]) => void) | undefined;
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      lifecycleTarget: null,
      runner: test.runner,
      registryResources: {
        fetchReleaseDocuments: () => new Promise((resolve) => {
          resolveFetch = resolve;
        }),
      },
    });
    const start = session.start();
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!));
    await start;

    const hydrate = session.setPackageIntent(
      'dlc:daoyuan.fixture',
      { operation: 'add-unlocked' },
    );
    await nextMicrotask();
    const prepare = fake.requests[1]!;
    fake.emit({
      kind: 'release-document-fetch-plan',
      sessionRevision: prepare.sessionRevision,
      actionId: prepare.actionId,
      requestId: prepare.actionId,
      resources: [{
        url: 'https://workshop-content.example/release-document.json',
        byteLength: 4,
      }],
    });
    await vi.waitFor(() => expect(resolveFetch).toBeDefined());

    await test.advance(90_000);
    resolveFetch!([new Uint8Array([1, 2, 3, 4])]);
    await expect(hydrate).rejects.toMatchObject({
      reason: 'batch-timeout', failure: { code: 'RELEASE_DOCUMENT_CLOSURE_INVALID' },
    });
    expect(fake.requests).toHaveLength(2);
    expect(session.getSnapshot().analysis.reason).toBe('check-incomplete');
  });

  it('rejects and terminates on an unexpected state while awaiting a fetch plan', async () => {
    const { fake, session } = await startSession();

    const imported = session.importCardFile(cardFile(new Uint8Array([1, 2, 3])));
    await vi.waitFor(() => expect(fake.requests[1]?.kind).toBe('import-card'));
    fake.emit(responseFor(fake.requests[1]!));
    await vi.waitFor(() => {
      expect(fake.requests[2]?.kind).toBe('prepare-actual-release-documents');
    });
    fake.emit(responseFor(fake.requests[2]!));

    await expect(imported).rejects.toBeInstanceOf(
      WorkshopPreviewWorkerProtocolError,
    );
    expect(fake.isTerminated()).toBe(true);
    expect(session.getSnapshot().analysis.reason).toBe('ended-reload-required');
  });

  it('terminates a pending file read on pagehide without creating a Worker', async () => {
    const fake = createFakeWorker();
    const lifecycle = createLifecycleTarget();
    const fixture = createSessionOptions(fake);
    const workerFactory = vi.fn(fixture.options.workerFactory);
    let resolveRead!: (buffer: ArrayBuffer) => void;
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      workerFactory,
      lifecycleTarget: lifecycle.target,
    });
    const imported = session.importCardFile({
      size: 3,
      arrayBuffer: () => new Promise<ArrayBuffer>((resolve) => {
        resolveRead = resolve;
      }),
    });
    expect(lifecycle.listenerCount()).toBe(1);
    expect(workerFactory).not.toHaveBeenCalled();

    lifecycle.pageHide(false);
    resolveRead(new Uint8Array([1, 2, 3]).buffer);
    await expect(imported).rejects.toBeInstanceOf(
      WorkshopPreviewSessionTerminatedError,
    );
    expect(workerFactory).not.toHaveBeenCalled();
    expect(fake.requests).toEqual([]);
  });

  it('lets the newest card selection win when file reads resolve out of order', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      lifecycleTarget: null,
    });
    let resolveFirst!: (buffer: ArrayBuffer) => void;
    let resolveSecond!: (buffer: ArrayBuffer) => void;
    const first = session.importCardFile({
      size: 1,
      arrayBuffer: () => new Promise<ArrayBuffer>((resolve) => {
        resolveFirst = resolve;
      }),
    });
    const second = session.importCardFile({
      size: 1,
      arrayBuffer: () => new Promise<ArrayBuffer>((resolve) => {
        resolveSecond = resolve;
      }),
    });

    resolveSecond(new Uint8Array([2]).buffer);
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[0]!));
    await nextMicrotask();
    const secondImportRequest = fake.requests[1]!;
    expect(secondImportRequest.kind).toBe('import-card');
    resolveFirst(new Uint8Array([1]).buffer);
    await expect(first).rejects.toBeInstanceOf(
      WorkshopPreviewActionSupersededError,
    );
    fake.emit(responseFor(secondImportRequest));
    await answerEmptyHydrationPlan(fake, 2);
    fake.emit(responseFor(fake.requests[3]!));
    await expect(second).resolves.toEqual(expect.any(Object));
    expect(fake.requests.filter(({ kind }) => kind === 'import-card')).toHaveLength(1);
  });

  it('lets a newer package action supersede a pending file read', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      lifecycleTarget: null,
    });
    let resolveRead!: (buffer: ArrayBuffer) => void;
    const imported = session.importCardFile({
      size: 1,
      arrayBuffer: () => new Promise<ArrayBuffer>((resolve) => {
        resolveRead = resolve;
      }),
    });
    const intent = session.setPackageIntent(
      'dlc:daoyuan.newer_action',
      { operation: 'add-unlocked' },
    );
    await nextMicrotask();
    const bootstrap = fake.requests[0]!;
    fake.emit(responseFor(bootstrap));
    await nextMicrotask();
    const intentRequest = fake.requests[1]!;
    expect(intentRequest.kind).toBe('set-package-intent');
    fake.emit(responseFor(intentRequest));
    await intent;

    resolveRead(new Uint8Array([1]).buffer);
    await expect(imported).rejects.toBeInstanceOf(
      WorkshopPreviewActionSupersededError,
    );
    expect(fake.requests.filter(({ kind }) => kind === 'import-card')).toHaveLength(0);
  });

  it('retains file preflight limits and local read causes before Worker startup', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const session = new WorkshopPreviewSession({ ...fixture.options, lifecycleTarget: null });
    const limit = LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.utf8Bytes;
    const read = vi.fn();
    await expect(session.importCardFile({ size: limit + 1, arrayBuffer: read })).rejects.toMatchObject({
      failure: { reason: 'LOCAL_SNAPSHOT_DECLARED_BYTES_EXCEEDED', resourceViolation: { limit, actual: limit + 1 } },
    });
    expect(read).not.toHaveBeenCalled();
    const cause = new Error('private file path');
    await expect(session.importCardFile({ size: 1, arrayBuffer: async () => { throw cause; } })).rejects.toMatchObject({
      failure: { reason: 'LOCAL_SNAPSHOT_FILE_READ_FAILED' }, cause: { cause },
    });
    await expect(session.importCardFile({ size: 1, arrayBuffer: async () => new ArrayBuffer(limit + 1) })).rejects.toMatchObject({
      failure: { reason: 'LOCAL_SNAPSHOT_INPUT_BYTES_EXCEEDED', resourceViolation: { limit, actual: limit + 1 } },
    });
    expect(fake.requests).toHaveLength(0);
  });

  it('lets an invalid newer file selection supersede a pending file read', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const workerFactory = vi.fn(fixture.options.workerFactory);
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      workerFactory,
      lifecycleTarget: null,
    });
    let resolveRead!: (buffer: ArrayBuffer) => void;
    const first = session.importCardFile({
      size: 1,
      arrayBuffer: () => new Promise<ArrayBuffer>((resolve) => {
        resolveRead = resolve;
      }),
    });

    await expect(session.importCardFile({
      size: LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.utf8Bytes + 1,
      arrayBuffer: vi.fn(),
    })).rejects.toBeInstanceOf(WorkshopPreviewWorkerActionError);
    resolveRead(new Uint8Array([1]).buffer);
    await expect(first).rejects.toBeInstanceOf(
      WorkshopPreviewActionSupersededError,
    );
    expect(workerFactory).not.toHaveBeenCalled();
  });

  it('fences timer expiry with both the latest revision and action ID', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const session = new WorkshopPreviewSession({
      ...fixture.options,
      lifecycleTarget: null,
    });
    const start = session.start();
    await nextMicrotask();
    const bootstrap = fake.requests[0]!;
    fake.emit(responseFor(bootstrap));
    await start;

    const action = session.setPackageIntent(
      'dlc:daoyuan.latest',
      { operation: 'add-unlocked' },
    );
    await nextMicrotask();
    const latest = fake.requests[1]!;
    const latestState = viewState({
      packageIntents: [{
        packageId: 'dlc:daoyuan.latest',
        operation: 'add-unlocked',
        version: null,
      }],
    });
    fake.emit(responseFor(latest, latestState));
    await action;

    const expiredState = viewState({
      analysis: {
        status: 'no-verdict',
        verdict: null,
        reason: 'snapshot-expired',
      },
      readOnly: true,
      projection: createEmptyLocalPreviewProjectionV1('snapshot-expired'),
    });
    fake.emit({
      kind: 'snapshot-expired',
      sessionRevision: bootstrap.sessionRevision,
      actionId: bootstrap.actionId,
      state: expiredState,
    });
    expect(session.getSnapshot()).toEqual(latestState);

    fake.emit({
      kind: 'snapshot-expired',
      sessionRevision: latest.sessionRevision,
      actionId: latest.actionId,
      state: expiredState,
    });
    expect(session.getSnapshot()).toEqual(expiredState);
  });

  it.each(['error', 'messageerror', 'invalid-message'] as const)(
    'terminates and requires reload after Worker %s',
    async (failure) => {
      const fake = createFakeWorker();
      const fixture = createSessionOptions(fake);
      const session = new WorkshopPreviewSession({
        ...fixture.options,
        lifecycleTarget: null,
      });
      const start = session.start();
      await nextMicrotask();
      if (failure === 'error') fake.emitError();
      else if (failure === 'messageerror') fake.emitMessageError();
      else fake.emitInvalidMessage();

      await expect(start).rejects.toMatchObject({
        code: failure === 'error'
          ? 'WORKER_LOAD_FAILED'
          : 'WORKER_COMMUNICATION_FAILED',
        stage: failure === 'error'
          ? 'worker-load'
          : 'worker-communication',
      });
      if (failure !== 'invalid-message') {
        await expect(start).rejects.toMatchObject({
          cause: { workload: { requestKind: 'bootstrap-registry', inputBytes: 4 } },
        });
      }
      expect(fake.isTerminated()).toBe(true);
      expect(session.getSnapshot().analysis.reason).toBe('ended-reload-required');
    },
  );

  it.each(['error', 'messageerror', 'dispose', 'pagehide'] as const)(
    'settles auxiliary requests with their original %s outcome after the main action finished',
    async (outcome) => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const fake = createFakeWorker();
      const lifecycle = createLifecycleTarget();
      const fixture = createSessionOptions(fake);
      const session = new WorkshopPreviewSession({ ...fixture.options, lifecycleTarget: lifecycle.target });
      try {
        const started = session.start();
        await nextMicrotask();
        fake.emit(responseFor(fake.requests[0]!));
        await started;
        const detail = session.loadLocalPreviewNodeDetail({
          nodeKind: 'package', ownerId: 'dlc:daoyuan.local_detail',
        }).catch((error: unknown) => error);
        const plan = session.createTavernApplyPlan('snapshot_pending').catch((error: unknown) => error);
        await vi.waitFor(() => {
          expect(fake.detailRequests).toHaveLength(1);
          expect(fake.tavernApplyRequests).toHaveLength(1);
        });
        if (outcome === 'error') fake.emitError();
        else if (outcome === 'messageerror') fake.emitMessageError();
        else if (outcome === 'dispose') session.dispose();
        else lifecycle.pageHide(false);

        const [detailFailure, planFailure] = await Promise.all([detail, plan]);
        if (outcome === 'error' || outcome === 'messageerror') {
          expect(detailFailure).toBeInstanceOf(WorkshopPreviewWorkerRuntimeError);
          expect(planFailure).toBe(detailFailure);
          expect(reporter.reports).toEqual([{
            failure: expect.objectContaining({ subsystem: 'session', operation: 'preview_detail' }),
            error: detailFailure,
          }]);
        } else {
          expect(detailFailure).toBeInstanceOf(WorkshopPreviewSessionTerminatedError);
          expect(planFailure).toBeInstanceOf(WorkshopPreviewSessionTerminatedError);
          expect(reporter.reports).toEqual([]);
        }
        expect(fake.isTerminated()).toBe(true);
      } finally {
        session.dispose();
        setWorkshopClientRemoteReporter(createFakeBrowserFailureReporter('rejected'));
      }
    },
  );
});

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
