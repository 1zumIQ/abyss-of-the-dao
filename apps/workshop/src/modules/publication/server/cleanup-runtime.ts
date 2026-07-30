import 'server-only';

import {
  createWorkshopBlobPlatform,
  resolveWorkshopBlobProviderConfig,
} from '#workshop/provider/blob';
import {
  workshopPublicationWorkflowStatus,
} from '#workshop/provider/publication-workflow-status';
import {
  resolveWorkshopRuntimeDatabaseConfig,
} from '@/platform/database/server/runtime-config';
import {
  withWorkshopDb,
  type WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import {
  createWorkshopPublicationCleanupService,
  type WorkshopPublicationCleanupService,
} from './cleanup-service';
import {
  createDrizzleWorkshopPublicationCleanupPersistence,
} from './drizzle-cleanup-persistence';

export function createWorkshopPublicationCleanupRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopPublicationCleanupService {
  const database = resolveWorkshopRuntimeDatabaseConfig(environment);
  const blob = resolveWorkshopBlobProviderConfig(environment);
  if (database.environment !== blob.environment) {
    throw new Error('Workshop publication cleanup environment isolation is invalid');
  }
  return createWorkshopPublicationCleanupService<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopPublicationCleanupPersistence(),
    runTransaction: (operation) => withWorkshopDb(
      (workshopDatabase) => workshopDatabase.transaction(operation),
      environment,
    ),
    blobPlatform: createWorkshopBlobPlatform(blob),
    workflow: workshopPublicationWorkflowStatus,
  });
}

let cleanupRuntime: WorkshopPublicationCleanupService | undefined;

/** Cleanup composes no signing key and stays lazy behind the maintenance route. */
export function getWorkshopPublicationCleanupService():
  WorkshopPublicationCleanupService {
  cleanupRuntime ??= createWorkshopPublicationCleanupRuntime();
  return cleanupRuntime;
}
