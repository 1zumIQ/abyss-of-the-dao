import 'server-only';

import { env } from 'cloudflare:workers';
import { getAgentByName } from 'agents';

import {
  publicationWorkflowInputCodec,
  publicationWorkflowInputDataSchemaV1,
} from '@daoyuan/publication/domain';
import {
  validationExecutionWorkflowInputCodec,
  validationRunIdSchema,
} from '@daoyuan/validation/domain';
import type { WorkshopWorkflowDispatchProvider, WorkshopWorkflowDispatchWork } from '@daoyuan/workflow-dispatch/server';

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

async function startInstance(
  binding: Workflow,
  workflowRunId: string,
  params: unknown,
): Promise<Readonly<{ workflowRunId: string }>> {
  try {
    const instance = await binding.create({ id: workflowRunId, params });
    return Object.freeze({ workflowRunId: instance.id });
  } catch (error) {
    const existing = await resolveExisting(binding, workflowRunId);
    if (existing) return existing;
    throw error;
  }
}

export const workshopWorkflowDispatchProvider:
WorkshopWorkflowDispatchProvider = Object.freeze({
  async start(work: WorkshopWorkflowDispatchWork) {
    if (work.kind === 'script_review') {
      // The attempt's Agent starts its Workflow so `ThinkWorkflow` has the
      // Agent context; a stable run ID makes a redelivered start find it.
      const workflowRunId = cloudflareWorkflowInstanceId('script-review', work.attemptId);
      const agent = await getAgentByName(env.WORKSHOP_SCRIPT_REVIEW_AGENT, work.attemptId);
      return Object.freeze({
        workflowRunId: await agent.startAnalysis(work.attemptId, workflowRunId),
      });
    }
    if (work.kind === 'validation') {
      const validationRunId = validationRunIdSchema.parse(work.validationRunId);
      return startInstance(
        env.WORKSHOP_VALIDATION_WORKFLOW,
        cloudflareValidationWorkflowInstanceId(validationRunId, work.dispatchId),
        validationExecutionWorkflowInputCodec.encode({ validationRunId }),
      );
    }

    const input = publicationWorkflowInputDataSchemaV1.parse({
      releasePublicationId: work.releasePublicationId,
      attemptId: work.attemptId,
    });
    return startInstance(
      env.WORKSHOP_PUBLICATION_WORKFLOW,
      cloudflareWorkflowInstanceId('publication', input.attemptId),
      publicationWorkflowInputCodec.encode(input),
    );
  },
});
