import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopPreviewBootstrapError,
} from '@/modules/local-preview/client/workshop-preview-errors';
import type {
  WorkshopPreviewSession,
} from '@/modules/local-preview/client/workshop-preview-session';

import { loadBrowserWorkshopPreviewSession } from './load-workshop-preview-session';

const registryBytes = Object.freeze({
  loadForWorker: async () => ({
    source: 'current' as const,
    descriptorBytes: new Uint8Array([1]),
    indexBytes: new Uint8Array([2]),
  }),
});
const workerFactory = () => ({} as Worker);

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
      loadModule,
      loadWorkerFactory: async () => workerFactory,
      registryBytes,
    }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(WorkshopPreviewBootstrapError);
    expect(error).toMatchObject({ stage });
    expect(String(error)).not.toMatch(/private|secret|file:|https:/u);
  });

  it('preserves the original same-realm cause for console inspection', async () => {
    const cause = new Error('original session construction failure');

    const error = await loadBrowserWorkshopPreviewSession({
      loadModule: async () => ({
        createBrowserWorkshopPreviewSession: () => {
          throw cause;
        },
      }),
      loadWorkerFactory: async () => workerFactory,
      registryBytes,
    }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(WorkshopPreviewBootstrapError);
    expect((error as Error).cause).toBe(cause);
  });

  it('forwards only the narrow Registry and Worker factory ports', async () => {
    const session = {} as WorkshopPreviewSession;
    const createBrowserWorkshopPreviewSession = vi.fn(() => session);

    await expect(loadBrowserWorkshopPreviewSession({
      loadModule: async () => ({ createBrowserWorkshopPreviewSession }),
      loadWorkerFactory: async () => workerFactory,
      registryBytes,
    })).resolves.toBe(session);
    expect(createBrowserWorkshopPreviewSession).toHaveBeenCalledWith(
      registryBytes,
      workerFactory,
    );
  });
});
