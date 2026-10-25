import 'server-only';

import { createWorkshopRuntimeDatabaseExecutor, withWorkshopDb } from '@/platform/database';
import type { WorkshopDatabaseExecutor, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { activeWorkshopValidationRuleset } from '@daoyuan/rules/submission';
import {
  createDrizzleValidationPorts,
} from './drizzle-service-dependencies';
import {
  createWorkshopValidationService,
  type WorkshopValidationService,
} from './service';

export function createWorkshopValidationExecutionService(
  environment: Readonly<Record<string, string | undefined>> = process.env,
  runDatabaseOperation: WorkshopDatabaseExecutor = withWorkshopDb,
): WorkshopValidationService<WorkshopDatabaseTransaction> {
  return createWorkshopValidationService<WorkshopDatabaseTransaction>({
    ...createDrizzleValidationPorts(
      environment,
      runDatabaseOperation,
    ),
    registry: activeWorkshopValidationRuleset,
  });
}

export function createWorkshopValidationWorkflowExecutionService(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopValidationService<WorkshopDatabaseTransaction> {
  return createWorkshopValidationExecutionService(
    environment,
    createWorkshopRuntimeDatabaseExecutor(),
  );
}
