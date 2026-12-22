/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';

import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';
import {
  attachWorkshopPreviewWorker,
  type WorkshopPreviewWorkerHost,
} from '@daoyuan/previewer/worker/runtime';
import { WorkshopWorkerUncaughtError } from '@daoyuan/previewer/worker/protocol';

import {
  WorkshopPreviewBootstrapError,
  WorkshopPreviewWorkerRuntimeError,
} from './errors';
import {
  WorkshopPreviewSession,
  type WorkshopPreviewWorkerLike,
} from './session';
import { recordWorkshopPreviewWorkerFailure } from '@daoyuan/previewer/worker/failure-reporter';

type Listener = (event: Event) => void;

/**
 * The real preview Worker runtime behind a dedicated Worker boundary. Messages
 * cross as structured clones; an error the runtime raises reaches the page as
 * browsers deliver it, an ErrorEvent with only its message and location.
 */
function createPreviewWorker(alterRequest: (message: unknown) => unknown): WorkshopPreviewWorkerLike {
  const pageListeners = new Map<string, Set<Listener>>();
  const workerListeners = new Set<(event: MessageEvent<unknown>) => void>();
  const dispatchToPage = (type: string, event: Event): void => {
    queueMicrotask(() => {
      for (const listener of pageListeners.get(type) ?? []) listener(event);
    });
  };
  const host: WorkshopPreviewWorkerHost = {
    addEventListener: (_type, listener) => { workerListeners.add(listener); },
    removeEventListener: (_type, listener) => { workerListeners.delete(listener); },
    postMessage: (message) => {
      dispatchToPage('message', new MessageEvent('message', { data: structuredClone(message) }));
    },
    reportError: (error) => {
      dispatchToPage('error', new ErrorEvent('error', {
        message: `Uncaught ${String(error)}`,
        filename: 'https://daoyuan.example/workshop/assets/preview-worker-abc.js',
        lineno: 3,
        colno: 9,
      }));
    },
  };
  const detach = attachWorkshopPreviewWorker(host, {
    acceptRegistrySnapshotBytes: async () => { throw new TypeError('Registry acceptance is not reached'); },
    resolverKernel: { solve: async () => ({}), memoryByteLength: () => null },
    reportFailure: recordWorkshopPreviewWorkerFailure,
  });
  return {
    addEventListener(type: string, listener: Listener) {
      const listeners = pageListeners.get(type) ?? new Set();
      listeners.add(listener);
      pageListeners.set(type, listeners);
    },
    removeEventListener(type: string, listener: Listener) {
      pageListeners.get(type)?.delete(listener);
    },
    postMessage(message: unknown) {
      const data = structuredClone(alterRequest(message));
      queueMicrotask(() => {
        for (const listener of workerListeners) listener(new MessageEvent('message', { data }));
      });
    },
    terminate: detach,
  } as WorkshopPreviewWorkerLike;
}

let reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
  setWorkshopClientRemoteReporter(reporter);
});

afterEach(() => {
  vi.restoreAllMocks();
  setWorkshopClientRemoteReporter(createFakeBrowserFailureReporter('rejected'));
});

describe('Local Preview Worker channel', () => {
  it('ends the session when the Worker receives a request it cannot decode', async () => {
    const session = new WorkshopPreviewSession({
      // A request from another protocol version, which no supported page sends.
      workerFactory: () => createPreviewWorker((message) => ({
        ...(message as Record<string, unknown>),
        schemaVersion: 3,
      })),
      registryBytes: {
        loadForWorker: async () => ({
          source: 'current',
          descriptorBytes: new Uint8Array([1]),
          indexBytes: new Uint8Array([2]),
        }),
      },
      registryResources: { fetchReleaseDocuments: async () => [] },
      lifecycleTarget: null,
    });

    const error = await session.start().then(
      () => { throw new TypeError('Expected the bootstrap to fail'); },
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(WorkshopPreviewBootstrapError);
    expect(error).toMatchObject({ stage: 'worker-runtime', code: 'WORKER_RUNTIME_FAILED' });
    const runtimeError = (error as Error).cause;
    expect(runtimeError).toBeInstanceOf(WorkshopPreviewWorkerRuntimeError);
    expect((runtimeError as Error).cause).toBeInstanceOf(WorkshopWorkerUncaughtError);
    expect((runtimeError as Error).cause).toMatchObject({
      message: expect.stringContaining('WorkshopPreviewWorkerMessageError'),
      filename: 'https://daoyuan.example/workshop/assets/preview-worker-abc.js',
      lineno: 3,
      colno: 9,
    });
    expect(session.getSnapshot().analysis.reason).toBe('ended-reload-required');
  });
});
