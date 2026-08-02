import 'server-only';

import { env } from 'cloudflare:workers';

import {
  validationExecutionWorkflowInputCodec,
  validationRunIdSchema,
} from '@/modules/validation/domain';
import type {
  WorkshopValidationExecutionDispatcher,
} from '@/modules/validation/server/request-service';
import { cloudflareWorkflowInstanceId } from './workflow-instance-id';

const KNOWN_STATUSES = new Set([
  'queued',
  'running',
  'paused',
  'errored',
  'terminated',
  'complete',
  'waiting',
  'waitingForPause',
]);

export const workshopValidationExecutionDispatcher:
WorkshopValidationExecutionDispatcher = Object.freeze({
  async enqueueValidationRun(rawValidationRunId) {
    const validationRunId = validationRunIdSchema.parse(rawValidationRunId);
    const workflowRunId = cloudflareWorkflowInstanceId(
      'validation',
      validationRunId,
    );
    const input = validationExecutionWorkflowInputCodec.encode({ validationRunId });
    try {
      const instance = await env.WORKSHOP_VALIDATION_WORKFLOW.create({
        id: workflowRunId,
        params: input,
      });
      return Object.freeze({ workflowRunId: instance.id });
    } catch (createError) {
      try {
        const existing = await env.WORKSHOP_VALIDATION_WORKFLOW.get(workflowRunId);
        const status = await existing.status();
        if (KNOWN_STATUSES.has(status.status)) {
          return Object.freeze({ workflowRunId: existing.id });
        }
      } catch {
        // The original create failure is the only safe error at this boundary.
      }
      throw createError;
    }
  },
});
