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

import type { WorkshopPreviewRegistryResourceReader } from '@daoyuan/previewer/workshop/client/release-document-fetch';

type WorkshopPreviewSessionModule = Readonly<{
  createBrowserWorkshopPreviewSession(
    registryBytes: WorkshopPreviewRegistryBytesPort,
    workerFactory: WorkshopPreviewWorkerFactory,
    registryResourceReader: WorkshopPreviewRegistryResourceReader,
  ): WorkshopPreviewSession;
}>;

export async function loadBrowserWorkshopPreviewSession(input: Readonly<{
  loadModule(): Promise<WorkshopPreviewSessionModule>;
  loadWorkerFactory(): Promise<WorkshopPreviewWorkerFactory>;
  loadRegistryResourceReader(): Promise<WorkshopPreviewRegistryResourceReader>;
  registryBytes: WorkshopPreviewRegistryBytesPort;
}>): Promise<WorkshopPreviewSession> {
  let sessionModule: WorkshopPreviewSessionModule;
  let workerFactory: WorkshopPreviewWorkerFactory;
  let registryResourceReader: WorkshopPreviewRegistryResourceReader;
  try {
    [sessionModule, workerFactory, registryResourceReader] = await Promise.all([
      input.loadModule(),
      input.loadWorkerFactory(),
      input.loadRegistryResourceReader(),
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
      registryResourceReader,
    );
  } catch (error) {
    throw new WorkshopPreviewBootstrapError('session-create', { cause: error });
  }
}

/**
 * Loads the session and the App's configured Worker and Registry reader on first
 * use, so their execution code stays outside the initial page bundle.
 */
export function createBrowserWorkshopPreviewSessionFactory(input: Readonly<{
  loadWorkerFactory(): Promise<WorkshopPreviewWorkerFactory>;
  loadRegistryResourceReader(): Promise<WorkshopPreviewRegistryResourceReader>;
  registryBytes: WorkshopPreviewRegistryBytesPort;
}>): () => Promise<WorkshopPreviewSession> {
  return () => loadBrowserWorkshopPreviewSession({
    loadModule: () => import('./create-session'),
    loadWorkerFactory: input.loadWorkerFactory,
    registryBytes: input.registryBytes,
    loadRegistryResourceReader: input.loadRegistryResourceReader,
  });
}
