import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { activeWorkshopValidationRuleset } from '@daoyuan/rules/submission';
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
  bindings: WorkshopValidationBindings,
): WorkshopValidationService<WorkshopDatabaseTransaction> {
  return createWorkshopValidationService<WorkshopDatabaseTransaction>({
    ...createDrizzleValidationPorts(environment, bindings),
    registry: activeWorkshopValidationRuleset,
  });
}
