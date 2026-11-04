import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { activeWorkshopValidationRuleset } from '@daoyuan/rules/submission';
import { createEntryContentResolver } from '@daoyuan/assets/server/entry-content-read-operations';
import {
  createDrizzleValidationPorts,
  type WorkshopValidationBindings,
} from './drizzle-service-dependencies';
import {
  createWorkshopValidationService,
  type WorkshopValidationService,
} from './service';

export function createWorkshopValidationExecutionService(
  environment: Readonly<Record<string, string | undefined>>,
  bindings: WorkshopValidationBindings & Readonly<{
    /** The environment's private store that holds Regex/script resources. */
    entryContentStore: Parameters<typeof createEntryContentResolver>[0]['privateStore'];
  }>,
): WorkshopValidationService<WorkshopDatabaseTransaction> {
  return createWorkshopValidationService<WorkshopDatabaseTransaction>({
    ...createDrizzleValidationPorts(environment, bindings),
    registry: activeWorkshopValidationRuleset,
    createEntryContentResolver: (packageRecordId) => createEntryContentResolver({
      privateStore: bindings.entryContentStore,
      packageRecordId,
    }),
  });
}
