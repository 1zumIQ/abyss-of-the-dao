import 'server-only';

import { env } from 'cloudflare:workers';

import {
  publicationWorkflowInputCodec,
  publicationWorkflowInputDataSchemaV1,
  publicationWorkflowRunIdSchema,
} from '@/modules/publication/domain';
import {
  validationExecutionWorkflowInputCodec,
  validationRunIdSchema,
  validationWorkflowRunIdSchema,
} from '@/modules/validation/domain';
import type {
  WorkshopWorkflowDispatchProvider,
  WorkshopWorkflowDispatchWork,
  WorkshopWorkflowProviderStatus,
} from '@/platform/workflow-dispatch';

import { cloudflareWorkflowInstanceId } from './workflow-instance-id';

const STATUS_MAP = Object.freeze({
  queued: 'pending',
  waiting: 'pending',
  running: 'running',
  paused: 'running',
  waitingForPause: 'running',
  complete: 'completed',
  errored: 'failed',
  terminated: 'cancelled',
  unknown: 'unknown',
} satisfies Readonly<Record<string, WorkshopWorkflowProviderStatus>>);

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
      const workflowRunId = cloudflareWorkflowInstanceId(
        'validation',
        validationRunId,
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

  async readStatus(work: WorkshopWorkflowDispatchWork, rawWorkflowRunId: string) {
    const workflowRunId = work.kind === 'validation'
      ? validationWorkflowRunIdSchema.parse(rawWorkflowRunId)
      : publicationWorkflowRunIdSchema.parse(rawWorkflowRunId);
    const binding = work.kind === 'validation'
      ? env.WORKSHOP_VALIDATION_WORKFLOW
      : env.WORKSHOP_PUBLICATION_WORKFLOW;
    const instance = await binding.get(workflowRunId);
    const status = await instance.status();
    return STATUS_MAP[status.status];
  },
});
