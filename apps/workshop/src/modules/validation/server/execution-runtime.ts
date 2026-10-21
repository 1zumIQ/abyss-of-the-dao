import 'server-only';

import {
  createWorkshopDatabaseExecutor,
  withWorkshopDb,
  type WorkshopDatabaseExecutor,
  type WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import { activeWorkshopValidationRuleset } from './active-ruleset';
import {
  createDrizzleWorkshopValidationServiceDependencies,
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
    ...createDrizzleWorkshopValidationServiceDependencies(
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
