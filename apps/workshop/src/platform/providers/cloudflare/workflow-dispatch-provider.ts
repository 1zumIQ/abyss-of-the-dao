import 'server-only';

import { env } from 'cloudflare:workers';

import {
  publicationWorkflowInputCodec,
  publicationWorkflowInputDataSchemaV1,
} from '@/modules/publication/domain';
import {
  validationExecutionWorkflowInputCodec,
  validationRunIdSchema,
} from '@/modules/validation/domain';
import type {
  WorkshopWorkflowDispatchProvider,
  WorkshopWorkflowDispatchWork,
} from '@/platform/workflow-dispatch';

import {
  cloudflareValidationWorkflowInstanceId,
  cloudflareWorkflowInstanceId,
} from './workflow-instance-id';

async function resolveExisting(
  binding: Workflow,
  workflowRunId: string,
): Promise<Readonly<{ workflowRunId: string }> | null> {
  try {
    const instance = await binding.get(workflowRunId);
    const status = await instance.status();
    if (status.status === 'unknown') return null;
    if (
      status.status === 'errored'
      || status.status === 'terminated'
      || status.status === 'complete'
    ) {
      await instance.restart();
    }
    return Object.freeze({ workflowRunId: instance.id });
  } catch {
    return null;
  }
}

export const workshopWorkflowDispatchProvider:
WorkshopWorkflowDispatchProvider = Object.freeze({
  async start(work: WorkshopWorkflowDispatchWork) {
    if (work.kind === 'validation') {
      const validationRunId = validationRunIdSchema.parse(work.validationRunId);
      const workflowRunId = cloudflareValidationWorkflowInstanceId(
        validationRunId,
        work.dispatchId,
      );
      try {
        const instance = await env.WORKSHOP_VALIDATION_WORKFLOW.create({
          id: workflowRunId,
          params: validationExecutionWorkflowInputCodec.encode({ validationRunId }),
        });
        return Object.freeze({ workflowRunId: instance.id });
      } catch (error) {
        const existing = await resolveExisting(
          env.WORKSHOP_VALIDATION_WORKFLOW,
          workflowRunId,
        );
        if (existing) return existing;
        throw error;
      }
    }

    const input = publicationWorkflowInputDataSchemaV1.parse({
      releasePublicationId: work.releasePublicationId,
      attemptId: work.attemptId,
    });
    const workflowRunId = cloudflareWorkflowInstanceId(
      'publication',
      input.attemptId,
    );
    try {
      const instance = await env.WORKSHOP_PUBLICATION_WORKFLOW.create({
        id: workflowRunId,
        params: publicationWorkflowInputCodec.encode(input),
      });
      return Object.freeze({ workflowRunId: instance.id });
    } catch (error) {
      const existing = await resolveExisting(
        env.WORKSHOP_PUBLICATION_WORKFLOW,
        workflowRunId,
      );
      if (existing) return existing;
      throw error;
    }
  },
});
