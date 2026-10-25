import 'server-only';

import {
  createWorkshopDatabaseExecutor,
  withWorkshopDb,
  type WorkshopDatabaseExecutor,
  type WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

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
    createWorkshopDatabaseExecutor(),
  );
}
