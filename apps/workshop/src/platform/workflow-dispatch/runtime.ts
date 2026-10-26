import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  createWorkshopWorkflowDispatchService,
  type WorkshopWorkflowDispatchProvider,
  type WorkshopWorkflowDispatchService,
} from '@daoyuan/workflow-dispatch/server';
import {
  workshopWorkflowDispatchProvider,
} from '#workshop/provider/workflow-dispatch-provider';
import { withWorkshopDb } from '@/platform/database';

import { createDrizzleWorkshopWorkflowDispatchPersistence } from './persistence';

function createRuntimeWorkshopWorkflowDispatchService(
  provider: WorkshopWorkflowDispatchProvider,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopWorkflowDispatchService {
  const runTransaction = <Result>(
    operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
  ) => withWorkshopDb(
    (database) => database.transaction(operation),
    environment,
  );
  return createWorkshopWorkflowDispatchService({
    environment: environment.DAOYUAN_ENVIRONMENT,
    persistence: createDrizzleWorkshopWorkflowDispatchPersistence(),
    provider,
    runTransaction,
  });
}

let service: WorkshopWorkflowDispatchService | undefined;

export function getWorkshopWorkflowDispatchService():
WorkshopWorkflowDispatchService {
  service ??= createRuntimeWorkshopWorkflowDispatchService(
    workshopWorkflowDispatchProvider,
  );
  return service;
}
