import 'server-only';

import { env } from 'cloudflare:workers';

import {
  publicationWorkflowInputCodec,
  type PublicationWorkflowInputEnvelopeV1,
  type WorkshopPublicationWorkflowDispatchService,
} from '@/modules/publication/domain';
import {
  createWorkshopPublicationWorkflowDispatcher as createDispatcher,
  type WorkshopPublicationWorkflowDispatcher,
} from '@/modules/publication/workflow/dispatcher-core';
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

async function startPublicationWorkflow(
  persisted: PublicationWorkflowInputEnvelopeV1,
): Promise<Readonly<{ runId: string }>> {
  const decoded = publicationWorkflowInputCodec.safeDecode(persisted);
  if (!decoded.success) {
    throw new Error('Publication Workflow input is invalid');
  }

  const runId = cloudflareWorkflowInstanceId(
    'publication',
    decoded.data.data.attemptId,
  );
  try {
    const instance = await env.WORKSHOP_PUBLICATION_WORKFLOW.create({
      id: runId,
      params: persisted,
    });
    return Object.freeze({ runId: instance.id });
  } catch (createError) {
    try {
      const existing = await env.WORKSHOP_PUBLICATION_WORKFLOW.get(runId);
      const status = await existing.status();
      if (KNOWN_STATUSES.has(status.status)) {
        return Object.freeze({ runId: existing.id });
      }
    } catch {
      // The create failure is the only safe error at this provider boundary.
    }
    throw createError;
  }
}

export function createWorkshopPublicationWorkflowDispatcher(
  service: WorkshopPublicationWorkflowDispatchService,
): WorkshopPublicationWorkflowDispatcher {
  return createDispatcher(service, startPublicationWorkflow);
}
