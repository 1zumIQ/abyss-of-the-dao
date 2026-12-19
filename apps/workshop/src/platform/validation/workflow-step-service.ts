import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  createWorkshopValidationExecutionService,
} from '@daoyuan/validation/server/execution-runtime';
import type { WorkshopValidationService } from '@daoyuan/validation/server/service';
import { createWorkshopRuntimeDatabaseExecutor } from '@/platform/database';
import { createWorkshopBlobReadPlatform } from '#workshop/provider/blob-read';
import { workshopValidationReplacementOriginals } from '@/platform/replacements/runtime';

import { workshopValidationBindings } from './bindings';

function createWorkshopValidationWorkflowExecutionService(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopValidationService<WorkshopDatabaseTransaction> {
  return createWorkshopValidationExecutionService(environment, {
    ...workshopValidationBindings,
    runDatabaseOperation: createWorkshopRuntimeDatabaseExecutor(),
    entryContentStore: createWorkshopBlobReadPlatform().privateStore,
    replacementOriginals: workshopValidationReplacementOriginals,
  });
}

let workflowStepService:
ReturnType<typeof createWorkshopValidationWorkflowExecutionService> | undefined;

export function getWorkshopValidationWorkflowStepService() {
  // A Cloudflare Workflow step must release its Neon WebSocket before the
  // callback settles. A request-scoped shared pool otherwise keeps the
  // invocation alive until Workers classifies it as hung.
  workflowStepService ??=
    createWorkshopValidationWorkflowExecutionService(process.env);
  return workflowStepService;
}
