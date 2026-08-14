import 'server-only';

import {
  getWorkshopImageAssetMaintenanceService,
} from '@/app/workshop/api/_lib/image-asset-runtime';
import {
  getWorkshopPublicationCleanupService,
} from '@/modules/publication/server/cleanup-runtime';
import {
  getWorkshopRegistryMaintenanceService,
} from '@/modules/publication/server/registry-publication-runtime';
import {
  getWorkshopWorkflowDispatchService,
} from '@/platform/providers/workflow-dispatch-runtime';

const ASSET_BATCH_SIZE = 4;
const PUBLICATION_CLEANUP_BATCH_SIZE = 4;
const SCHEDULED_WORK_WINDOW_MS = 4 * 60 * 1_000;

export type WorkshopScheduledMaintenanceResult = Readonly<{
  assets: Readonly<{
    expiry: Awaited<ReturnType<
      ReturnType<typeof getWorkshopImageAssetMaintenanceService>['runExpiryBatch']
    >>;
    garbageCollection: Awaited<ReturnType<
      ReturnType<typeof getWorkshopImageAssetMaintenanceService>['runGcBatch']
    >>;
  }>;
  publicationCleanup: Awaited<ReturnType<
    ReturnType<typeof getWorkshopPublicationCleanupService>['runCleanupBatch']
  >>;
  registry: Awaited<ReturnType<
    ReturnType<typeof getWorkshopRegistryMaintenanceService>['runMaintenance']
  >>;
  workflowDispatch: Awaited<ReturnType<
    ReturnType<typeof getWorkshopWorkflowDispatchService>['runMaintenance']
  >>;
}>;

export function runWorkshopWorkflowDispatchMaintenance() {
  return getWorkshopWorkflowDispatchService().runMaintenance();
}

/**
 * One fair bounded pass per trigger. Each maintenance service owns its leases,
 * retries, and database fences; the scheduler only composes independent work.
 */
export async function runWorkshopScheduledMaintenance(
  scheduledAt: number,
): Promise<WorkshopScheduledMaintenanceResult> {
  const assets = getWorkshopImageAssetMaintenanceService();
  const cleanup = getWorkshopPublicationCleanupService();
  const registry = getWorkshopRegistryMaintenanceService();
  const workflowDispatch = getWorkshopWorkflowDispatchService();
  const deadlineAt = Math.max(Date.now(), scheduledAt) + SCHEDULED_WORK_WINDOW_MS;

  const [assetResult, publicationCleanup, registryResult, dispatchResult] =
    await Promise.all([
    Promise.all([
      assets.runExpiryBatch(ASSET_BATCH_SIZE),
      assets.runGcBatch(ASSET_BATCH_SIZE),
    ]),
    cleanup.runCleanupBatch(PUBLICATION_CLEANUP_BATCH_SIZE, { deadlineAt }),
    registry.runMaintenance(),
    workflowDispatch.runMaintenance(),
  ]);

  return Object.freeze({
    assets: Object.freeze({
      expiry: assetResult[0],
      garbageCollection: assetResult[1],
    }),
    publicationCleanup,
    registry: registryResult,
    workflowDispatch: dispatchResult,
  });
}
