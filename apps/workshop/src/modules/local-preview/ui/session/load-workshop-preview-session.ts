'use client';

import {
  WorkshopPreviewBootstrapError,
} from '@/modules/local-preview/client/workshop-preview-errors';
import type {
  WorkshopPreviewRegistryBytesPort,
  WorkshopPreviewSession,
} from '@/modules/local-preview/client/workshop-preview-session';

import type {
  WorkshopPreviewWorkerFactory,
} from './create-workshop-preview-session';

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
