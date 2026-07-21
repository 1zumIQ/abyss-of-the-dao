import { describe, expect, it, vi } from 'vitest';

import { LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 } from '@/modules/local-preview/domain';
import { createEmptyLocalPreviewProjectionV1 } from '@/modules/local-preview/ui/view-model';
import {
  consumerDirectoryPageCodec,
  packageListQueryCodec,
} from '@/modules/registry/domain';
import {
  decodeWorkshopConsumerRegistryRequest,
  decodeWorkshopPreviewWorkerRequest,
  encodeWorkshopConsumerRegistryResponse,
  encodeWorkshopPreviewWorkerResponse,
  type WorkshopConsumerRegistryRequestV1,
  type WorkshopConsumerRegistryResponseV1,
  workshopPreviewWorkerViewStateSchemaV2,
  type WorkshopPreviewWorkerRequestV2,
  type WorkshopPreviewWorkerResponseV2,
  type WorkshopPreviewWorkerViewStateV2,
} from '@/modules/local-preview/worker';

import {
  WorkshopPreviewActionSupersededError,
  WorkshopPreviewSession,
  WorkshopPreviewSessionTerminatedError,
  WorkshopPreviewWorkerActionError,
  WorkshopPreviewWorkerProtocolError,
  type WorkshopPreviewLifecycleTarget,
  type WorkshopPreviewRegistrySnapshotSourceV1,
  type WorkshopPreviewWorkerLike,
} from './workshop-preview-session';

function viewState(
  overrides: Partial<WorkshopPreviewWorkerViewStateV2> = {},
): WorkshopPreviewWorkerViewStateV2 {
  return workshopPreviewWorkerViewStateSchemaV2.parse({
    analysis: {
      status: 'no-verdict',
      verdict: null,
      reason: 'pending-card-context',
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
    ...overrides,
  });
}

type WorkerListener = (event: MessageEvent<unknown>) => void;
type ErrorListener = (event: Event) => void;

function createFakeWorker() {
  const messages = new Set<WorkerListener>();
  const messageErrors = new Set<WorkerListener>();
  const errors = new Set<ErrorListener>();
  const requests: WorkshopPreviewWorkerRequestV2[] = [];
  const consumerRequests: WorkshopConsumerRegistryRequestV1[] = [];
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
        consumerRequests.push(decodeWorkshopConsumerRegistryRequest(cloned));
      } catch {
        requests.push(decodeWorkshopPreviewWorkerRequest(cloned));
      }
    },
    terminate(): void {
      terminated = true;
    },
  } as unknown as WorkshopPreviewWorkerLike;

  return {
    worker,
    requests,
    consumerRequests,
    transferCounts,
    isTerminated: () => terminated,
    emit(response: WorkshopPreviewWorkerResponseV2): void {
      const event = new MessageEvent('message', {
        data: encodeWorkshopPreviewWorkerResponse(response),
      });
      for (const listener of messages) listener(event);
    },
    emitConsumer(response: WorkshopConsumerRegistryResponseV1): void {
      const event = new MessageEvent('message', {
        data: encodeWorkshopConsumerRegistryResponse(response),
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
  request: WorkshopPreviewWorkerRequestV2,
  state: WorkshopPreviewWorkerViewStateV2 = viewState(),
): WorkshopPreviewWorkerResponseV2 {
  return {
    kind: 'state',
    sessionRevision: request.sessionRevision,
    actionId: request.actionId,
    state,
  };
}

async function nextMicrotask(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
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
          source: 'current' as const,
          descriptorBytes,
          indexBytes,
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

describe('Workshop preview client session', () => {
  it('runs request-fenced Registry queries beside a pending mutation', async () => {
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

    const mutation = session.setPackageIntent(
      'dlc:daoyuan.concurrent',
      { operation: 'add-unlocked' },
    );
    await nextMicrotask();
    const mutationRequest = fake.requests[1]!;
    const checkingState = session.getSnapshot();
    expect(checkingState.analysis.status).toBe('checking');

    const query = session.queryConsumerRegistry({
      kind: 'directory',
      query: packageListQueryCodec.encode({
        query: null,
        type: 'all',
        cursor: null,
        limit: 30,
      }),
    });
    await nextMicrotask();
    expect(fake.requests).toHaveLength(2);
    expect(mutationRequest.sessionRevision).toBe(2);
    expect(fake.consumerRequests).toHaveLength(1);
    const queryRequest = fake.consumerRequests[0]!;
    const result = {
      kind: 'directory' as const,
      projection: consumerDirectoryPageCodec.encode({
        items: [],
        nextCursor: null,
      }),
    };

    fake.emitConsumer({
      channel: 'consumer-registry',
      requestId: 'unrelated_request',
      status: 'success',
      result,
    });
    expect(session.getSnapshot()).toBe(checkingState);

    fake.emitConsumer({
      channel: 'consumer-registry',
      requestId: queryRequest.requestId,
      status: 'success',
      result,
    });
    await expect(query).resolves.toEqual(result);
    expect(session.getSnapshot()).toBe(checkingState);

    const completedState = viewState({
      packageIntents: [{
        packageId: 'dlc:daoyuan.concurrent',
        operation: 'add-unlocked',
        version: null,
      }],
    });
    fake.emit(responseFor(mutationRequest, completedState));
    await expect(mutation).resolves.toEqual(completedState);
  });

  it('rejects pending Registry queries when the shared session ends', async () => {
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
    const query = session.queryConsumerRegistry({
      kind: 'latest-package',
      packageId: 'dlc:daoyuan.pending',
    });
    await nextMicrotask();

    session.dispose();

    await expect(query).rejects.toBeInstanceOf(
      WorkshopPreviewSessionTerminatedError,
    );
  });

  it('fails closed when a matching request ID returns the wrong page kind', async () => {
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
    const query = session.queryConsumerRegistry({
      kind: 'latest-package',
      packageId: 'dlc:daoyuan.mismatched',
    });
    await nextMicrotask();

    fake.emitConsumer({
      channel: 'consumer-registry',
      requestId: fake.consumerRequests[0]!.requestId,
      status: 'success',
      result: {
        kind: 'directory',
        projection: consumerDirectoryPageCodec.encode({
          items: [],
          nextCursor: null,
        }),
      },
    });

    await expect(query).rejects.toBeInstanceOf(
      WorkshopPreviewWorkerProtocolError,
    );
    expect(fake.isTerminated()).toBe(true);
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

  it.each([
    'current',
    'last-known-good',
  ] satisfies WorkshopPreviewRegistrySnapshotSourceV1[])(
    'publishes the %s Registry source only after bootstrap commits',
    async (source) => {
      const fake = createFakeWorker();
      const fixture = createSessionOptions(fake);
      const session = new WorkshopPreviewSession({
        ...fixture.options,
        lifecycleTarget: null,
        registryBytes: {
          loadForWorker: async () => ({
            source,
            descriptorBytes: fixture.descriptorBytes,
            indexBytes: fixture.indexBytes,
          }),
        },
      });
      const observedSources:
        Array<WorkshopPreviewRegistrySnapshotSourceV1 | null> = [];
      const unsubscribe = session.subscribe(() => {
        observedSources.push(session.getRegistrySnapshotSource());
      });

      const start = session.start();
      await nextMicrotask();
      expect(session.getRegistrySnapshotSource()).toBeNull();
      const bootstrap = fake.requests[0]!;
      expect(bootstrap).not.toHaveProperty('source');
      expect(bootstrap).not.toHaveProperty('locator');

      fake.emit(responseFor(bootstrap));
      await expect(start).resolves.toEqual(expect.any(Object));
      expect(session.getRegistrySnapshotSource()).toBe(source);
      expect(observedSources.at(-1)).toBe(source);

      session.dispose();
      expect(session.getRegistrySnapshotSource()).toBeNull();
      expect(observedSources.at(-1)).toBeNull();
      unsubscribe();
    },
  );

  it('does not publish a Registry source for failed or stale bootstrap actions', async () => {
    for (const outcome of ['error', 'stale'] as const) {
      const fake = createFakeWorker();
      const fixture = createSessionOptions(fake);
      const session = new WorkshopPreviewSession({
        ...fixture.options,
        lifecycleTarget: null,
        registryBytes: {
          loadForWorker: async () => ({
            source: 'last-known-good',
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
          code: 'REGISTRY_INVALID',
        }
        : {
          kind: 'stale',
          sessionRevision: bootstrap.sessionRevision,
          actionId: bootstrap.actionId,
        });

      if (outcome === 'error') {
        await expect(start).rejects.toBeInstanceOf(
          WorkshopPreviewWorkerActionError,
        );
      } else {
        await expect(start).rejects.toBeInstanceOf(
          WorkshopPreviewActionSupersededError,
        );
      }
      expect(session.getRegistrySnapshotSource()).toBeNull();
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
    expect(session.getSnapshot().packageIntents).toEqual([]);
    fake.emit(responseFor(secondRequest, viewState({
      packageIntents: [{
        packageId: 'dlc:daoyuan.beta',
        operation: 'add-unlocked',
        version: null,
      }],
    })));

    await expect(second).resolves.toEqual(expect.objectContaining({
      packageIntents: [expect.objectContaining({
        packageId: 'dlc:daoyuan.beta',
      })],
    }));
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

    const imported = session.importCardBytes(new Uint8Array([1, 2, 3]));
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
        coverage: 'partial',
        coreVersion: null,
        managedEntries: { exact: 0, modified: 0, ambiguous: 0, unmatched: 0 },
        diagnostics: [],
      },
    });
    fake.emit(responseFor(fake.requests[0]!, genericState));

    await expect(imported).resolves.toEqual(genericState);
  });

  it('fetches ReleaseDocuments only through a Worker-issued one-use plan', async () => {
    const fake = createFakeWorker();
    const fixture = createSessionOptions(fake);
    const releaseBytes = new Uint8Array([1, 2, 3, 4]);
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

    const hydrate = session.hydrateReleaseDocuments([{
      packageId: 'dlc:daoyuan.fixture',
      version: '1.0.0',
    }]);
    await nextMicrotask();
    const prepare = fake.requests[1]!;
    expect(prepare.kind).toBe('prepare-release-documents');
    fake.emit({
      kind: 'release-document-fetch-plan',
      sessionRevision: prepare.sessionRevision,
      actionId: prepare.actionId,
      requestId: prepare.actionId,
      resources: [{
        url: 'https://workshop-content.example/packages/release-document.json',
        byteLength: releaseBytes.byteLength,
      }],
    });
    await nextMicrotask();
    expect(fetchReleaseDocuments).toHaveBeenCalledWith(
      [{
        url: 'https://workshop-content.example/packages/release-document.json',
        byteLength: releaseBytes.byteLength,
      }],
      { signal: expect.any(AbortSignal) },
    );
    const complete = fake.requests[2]!;
    expect(complete).toEqual(expect.objectContaining({
      kind: 'complete-release-documents',
      requestId: prepare.actionId,
      documents: [{ bytes: releaseBytes }],
    }));
    expect(complete).not.toHaveProperty('packageId');
    expect(fake.transferCounts).toEqual([2, 0, 1]);
    fake.emit(responseFor(complete, viewState({
      closure: {
        status: 'complete',
        releases: 1,
        releaseDocumentBytes: 4,
        entries: 1,
        withdrawn: 0,
      },
    })));
    await expect(hydrate).resolves.toEqual(expect.objectContaining({
      closure: expect.objectContaining({ status: 'complete' }),
    }));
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

    const hydrate = session.hydrateReleaseDocuments([{
      packageId: 'dlc:daoyuan.fixture',
      version: '1.0.0',
    }]);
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
      packageIntents: [expect.objectContaining({ packageId: 'dlc:daoyuan.newer' })],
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

    const hydrate = session.hydrateReleaseDocuments([{
      packageId: 'dlc:daoyuan.fixture',
      version: '1.0.0',
    }]);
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

  it('rejects and terminates on an unexpected state while awaiting a fetch plan', async () => {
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

    const hydrate = session.hydrateReleaseDocuments([{
      packageId: 'dlc:daoyuan.fixture',
      version: '1.0.0',
    }]);
    await nextMicrotask();
    fake.emit(responseFor(fake.requests[1]!));

    await expect(hydrate).rejects.toBeInstanceOf(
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

      await expect(start).rejects.toBeInstanceOf(WorkshopPreviewWorkerProtocolError);
      expect(fake.isTerminated()).toBe(true);
      expect(session.getSnapshot().analysis.reason).toBe('ended-reload-required');
    },
  );
});
