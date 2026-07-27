import 'server-only';

import { start } from 'workflow/api';

import {
  validationExecutionWorkflowInputCodec,
} from '@/modules/validation/domain';
import type {
  WorkshopValidationExecutionDispatcher,
} from '@/modules/validation/server/request-service';

import { validationExecutionWorkflow } from './validation-execution';

export const workshopValidationExecutionDispatcher:
WorkshopValidationExecutionDispatcher = Object.freeze({
  async enqueueValidationRun(validationRunId) {
    const run = await start(validationExecutionWorkflow, [
      validationExecutionWorkflowInputCodec.encode({ validationRunId }),
    ]);
    return Object.freeze({ workflowRunId: run.runId });
  },
});
