import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopPreviewBootstrapError,
} from '@daoyuan/previewer/workshop/client/errors';
import type {
  WorkshopPreviewSession,
} from '@daoyuan/previewer/workshop/client/session';

import type { EmbedCapabilities } from '@daoyuan/embed/host/capabilities';

import { loadBrowserWorkshopPreviewSession } from './load-session';

const registryBytes = Object.freeze({
  loadForWorker: async () => ({
    source: 'current' as const,
    descriptorBytes: new Uint8Array([1]),
    indexBytes: new Uint8Array([2]),
  }),
});
const registryResourceReader = {
  assertResource: (resource: { url: string; byteLength: number }) => resource,
  readBytes: async () => new Uint8Array(),
};
const workerFactory = () => ({} as Worker);
const capabilities: EmbedCapabilities = Object.freeze({
  moduleScript: true,
  fetch: true,
  abortController: true,
  abortSignalTimeout: true,
  abortSignalAny: true,
  abortSignalReason: true,
  abortSignalThrowIfAborted: true,
  customElements: true,
  shadowRoot: true,
  attachShadow: true,
  mutationObserver: true,
  pointerEvents: true,
  cryptoRandomValues: true,
  cryptoRandomUUID: true,
  messageChannel: true,
  structuredClone: true,
  worker: true,
  webAssembly: true,
});

describe('Workshop preview session module bootstrap', () => {
  it.each([
    {
      stage: 'session-module-load' as const,
      loadModule: async () => {
        throw new Error('https://private.example/chunk.js?secret=module');
      },
    },
    {
      stage: 'session-create' as const,
      loadModule: async () => ({
        createBrowserWorkshopPreviewSession: () => {
          throw new Error('file:///private/session?secret=create');
        },
      }),
    },
  ])('sanitizes the $stage boundary', async ({ stage, loadModule }) => {
    const error = await loadBrowserWorkshopPreviewSession({
      capabilities,
      loadModule,
      loadWorkerFactory: async () => workerFactory,
      registryBytes,
      loadRegistryResourceReader: async () => registryResourceReader,
    }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(WorkshopPreviewBootstrapError);
    expect(error).toMatchObject({ stage, message: 'Workshop preview bootstrap could not be completed' });
  });

  it('preserves the original same-realm cause for console inspection', async () => {
    const cause = new Error('original session construction failure');

    const error = await loadBrowserWorkshopPreviewSession({
      capabilities,
      loadModule: async () => ({
        createBrowserWorkshopPreviewSession: () => {
          throw cause;
        },
      }),
      loadWorkerFactory: async () => workerFactory,
      registryBytes,
      loadRegistryResourceReader: async () => registryResourceReader,
    }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(WorkshopPreviewBootstrapError);
    expect((error as Error).cause).toBe(cause);
  });

  it.each([
    ['preview_session', 'loadModule'],
    ['preview_worker', 'loadWorkerFactory'],
    ['registry_resource_reader', 'loadRegistryResourceReader'],
  ] as const)('names the %s part whose chunk did not load', async (component, part) => {
    const cause = new Error('https://private.example/reader.js?secret=module');
    const createBrowserWorkshopPreviewSession = vi.fn();
    const error = await loadBrowserWorkshopPreviewSession({
      capabilities,
      loadModule: async () => ({ createBrowserWorkshopPreviewSession }),
      loadWorkerFactory: async () => workerFactory,
      loadRegistryResourceReader: async () => registryResourceReader,
      registryBytes,
      [part]: async () => { throw cause; },
    }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(WorkshopPreviewBootstrapError);
    expect(error).toMatchObject({
      stage: 'session-module-load', message: 'Workshop preview bootstrap could not be completed',
      cause: { component, reason: 'module-load-failed', cause },
    });
    expect(createBrowserWorkshopPreviewSession).not.toHaveBeenCalled();
  });

  it('forwards only the narrow Registry and Worker factory ports', async () => {
    const session = {} as WorkshopPreviewSession;
    const createBrowserWorkshopPreviewSession = vi.fn(() => session);

    await expect(loadBrowserWorkshopPreviewSession({
      capabilities,
      loadModule: async () => ({ createBrowserWorkshopPreviewSession }),
      loadWorkerFactory: async () => workerFactory,
      registryBytes,
      loadRegistryResourceReader: async () => registryResourceReader,
    })).resolves.toBe(session);
    expect(createBrowserWorkshopPreviewSession).toHaveBeenCalledWith(
      registryBytes,
      workerFactory,
      registryResourceReader,
    );
  });

  it('rejects a browser without required features before loading any module', async () => {
    const loadModule = vi.fn();
    const loadWorkerFactory = vi.fn();
    const loadRegistryResourceReader = vi.fn();

    const error = await loadBrowserWorkshopPreviewSession({
      // AbortSignal.any has a fallback, so its absence alone never blocks preview.
      capabilities: { ...capabilities, abortSignalAny: false, worker: false, webAssembly: false },
      loadModule,
      loadWorkerFactory,
      loadRegistryResourceReader,
      registryBytes,
    }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(WorkshopPreviewBootstrapError);
    expect(error).toMatchObject({
      stage: 'browser-capabilities',
      code: 'BROWSER_CAPABILITIES_MISSING',
      retryable: false,
      missingCapabilities: ['Worker', 'WebAssembly'],
    });
    expect(loadModule).not.toHaveBeenCalled();
    expect(loadWorkerFactory).not.toHaveBeenCalled();
    expect(loadRegistryResourceReader).not.toHaveBeenCalled();
  });
});
