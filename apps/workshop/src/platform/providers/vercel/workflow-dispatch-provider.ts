import 'server-only';

import { getRun, start } from 'workflow/api';

import {
  publicationWorkflowInputCodec,
  publicationWorkflowInputDataSchemaV1,
} from '@/modules/publication/domain';
import { releasePublicationWorkflow } from '@/modules/publication/workflow';
import {
  validationExecutionWorkflowInputCodec,
  validationRunIdSchema,
} from '@/modules/validation/domain';
import { validationExecutionWorkflow } from '@/modules/validation/workflow';
import type {
  WorkshopWorkflowDispatchProvider,
  WorkshopWorkflowDispatchWork,
} from '@/platform/workflow-dispatch';

export const workshopWorkflowDispatchProvider:
WorkshopWorkflowDispatchProvider = Object.freeze({
  async start(work: WorkshopWorkflowDispatchWork) {
    if (work.kind === 'validation') {
      const validationRunId = validationRunIdSchema.parse(work.validationRunId);
      const run = await start(validationExecutionWorkflow, [
        validationExecutionWorkflowInputCodec.encode({ validationRunId }),
      ]);
      return Object.freeze({ workflowRunId: run.runId });
    }
    const input = publicationWorkflowInputDataSchemaV1.parse({
      releasePublicationId: work.releasePublicationId,
      attemptId: work.attemptId,
    });
    const run = await start(releasePublicationWorkflow, [
      publicationWorkflowInputCodec.encode(input),
    ]);
    return Object.freeze({ workflowRunId: run.runId });
  },

  async readStatus(_work: WorkshopWorkflowDispatchWork, workflowRunId: string) {
    return getRun(workflowRunId).status;
  },
});
