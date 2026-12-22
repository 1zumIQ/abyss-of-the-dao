import 'server-only';

import { createWorkshopBlobPlatform } from '#workshop/provider/blob';
import { resolveWorkshopR2RuntimeConfig } from '@daoyuan/blob/workshop/server/r2-runtime-config';
import {
  workshopPublicationWorkflowStatus,
} from '#workshop/provider/publication-workflow-status';
import { createWorkshopTransactionRunner } from '@/platform/database';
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
  return createWorkshopPublicationCleanupService<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopPublicationCleanupPersistence(),
    runTransaction: createWorkshopTransactionRunner(environment),
    blobPlatform: createWorkshopBlobPlatform(resolveWorkshopR2RuntimeConfig(environment)),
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
