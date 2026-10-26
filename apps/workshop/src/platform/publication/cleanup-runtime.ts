import 'server-only';

import {
  createWorkshopBlobPlatform,
  resolveWorkshopBlobProviderConfig,
} from '#workshop/provider/blob';
import {
  workshopPublicationWorkflowStatus,
} from '#workshop/provider/publication-workflow-status';
import { resolveWorkshopRuntimeDatabaseConfig } from '@/platform/database';
import { withWorkshopDb } from '@/platform/database';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import {
  createWorkshopPublicationCleanupService,
  type WorkshopPublicationCleanupService,
} from '@daoyuan/publication/server/cleanup-service';
import {
  createDrizzleWorkshopPublicationCleanupPersistence,
} from '@daoyuan/publication/server/drizzle-cleanup-persistence';

function createWorkshopPublicationCleanupRuntime(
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

/** Cleanup composes no signing key and stays lazy behind its Queue consumer. */
export function getWorkshopPublicationCleanupService():
  WorkshopPublicationCleanupService {
  cleanupRuntime ??= createWorkshopPublicationCleanupRuntime();
  return cleanupRuntime;
}
