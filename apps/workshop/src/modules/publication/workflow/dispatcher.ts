import 'server-only';

import { start } from 'workflow/api';

import type {
  PublicationWorkflowInputEnvelopeV1,
  WorkshopPublicationWorkflowDispatchService,
} from '@/modules/publication/domain';
import {
  createWorkshopPublicationWorkflowDispatcher,
  type WorkshopPublicationWorkflowDispatcher,
} from './dispatcher-core';
import { releasePublicationWorkflow } from './release-publication';

/** Static imported-workflow call required by Workflow SDK discovery. */
export async function startReleasePublicationWorkflow(
  input: PublicationWorkflowInputEnvelopeV1,
): Promise<Readonly<{ runId: string }>> {
  const run = await start(releasePublicationWorkflow, [input]);
  return Object.freeze({ runId: run.runId });
}

export function createVercelWorkshopPublicationWorkflowDispatcher(
  service: WorkshopPublicationWorkflowDispatchService,
): WorkshopPublicationWorkflowDispatcher {
  return createWorkshopPublicationWorkflowDispatcher(
    service,
    startReleasePublicationWorkflow,
  );
}
