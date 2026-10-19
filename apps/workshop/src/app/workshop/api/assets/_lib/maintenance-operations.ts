import 'server-only';

import { deferWorkshopCleanupOutbox } from '@/modules/cleanup/server/publisher';
import {
  createDrizzleWorkshopImageMaintenancePersistence,
} from '@/modules/assets/server/drizzle-maintenance-persistence';
import {
  createWorkshopImageAssetMaintenanceOperations,
  type WorkshopImageAssetMaintenanceOperations,
} from '@/modules/assets/server/maintenance-operations';
import { createWorkshopBlobPlatform } from '#workshop/provider/blob';
import { withWorkshopDb } from '@/platform/database/server/client';

let operations: WorkshopImageAssetMaintenanceOperations | undefined;

export function loadWorkshopImageAssetMaintenanceOperations():
WorkshopImageAssetMaintenanceOperations {
  if (operations) return operations;
  const blobPlatform = createWorkshopBlobPlatform();
  operations = createWorkshopImageAssetMaintenanceOperations({
    persistence: createDrizzleWorkshopImageMaintenancePersistence(),
    privateStore: blobPlatform.privateStore,
    environment: blobPlatform.environment,
    runTransaction: operation => withWorkshopDb(
      database => database.transaction(operation),
      process.env,
    ),
    deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, process.env),
  });
  return operations;
}
