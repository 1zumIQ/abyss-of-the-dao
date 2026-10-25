'use client';

import {
  WorkshopPreviewBootstrapError,
} from '@daoyuan/previewer/workshop/client/errors';
import type {
  WorkshopPreviewRegistryBytesPort,
  WorkshopPreviewSession,
} from '@daoyuan/previewer/workshop/client/session';

import type {
  WorkshopPreviewWorkerFactory,
} from './create-session';

type WorkshopPreviewSessionModule = Readonly<{
  createBrowserWorkshopPreviewSession(
    registryBytes: WorkshopPreviewRegistryBytesPort,
    workerFactory: WorkshopPreviewWorkerFactory,
  ): WorkshopPreviewSession;
}>;

export async function loadBrowserWorkshopPreviewSession(input: Readonly<{
  loadModule(): Promise<WorkshopPreviewSessionModule>;
  loadWorkerFactory(): Promise<WorkshopPreviewWorkerFactory>;
  registryBytes: WorkshopPreviewRegistryBytesPort;
}>): Promise<WorkshopPreviewSession> {
  let sessionModule: WorkshopPreviewSessionModule;
  let workerFactory: WorkshopPreviewWorkerFactory;
  try {
    [sessionModule, workerFactory] = await Promise.all([
      input.loadModule(),
      input.loadWorkerFactory(),
    ]);
  } catch (error) {
    throw new WorkshopPreviewBootstrapError('session-module-load', {
      cause: error,
    });
  }

  try {
    return sessionModule.createBrowserWorkshopPreviewSession(
      input.registryBytes,
      workerFactory,
    );
  } catch (error) {
    throw new WorkshopPreviewBootstrapError('session-create', { cause: error });
  }
}

/**
 * Loads the session module and the App's configured Worker on first use,
 * so neither enters the initial page bundle.
 */
export function createBrowserWorkshopPreviewSessionFactory(input: Readonly<{
  loadWorkerFactory(): Promise<WorkshopPreviewWorkerFactory>;
  registryBytes: WorkshopPreviewRegistryBytesPort;
}>): () => Promise<WorkshopPreviewSession> {
  return () => loadBrowserWorkshopPreviewSession({
    loadModule: () => import('./create-session'),
    loadWorkerFactory: input.loadWorkerFactory,
    registryBytes: input.registryBytes,
  });
}
