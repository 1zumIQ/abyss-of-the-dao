import 'server-only';

import { WorkshopMutationOutcomeUnknownError } from '@/platform/mutation-outcome';
import { getWorkshopWorkflowDispatchService } from '@/platform/workflow-dispatch/runtime';

/**
 * Starts the Workflow for a publication whose ready attempt has already
 * committed. Dispatch claims, failure settlement, and later recovery are
 * durable, so a failure here only means the caller cannot tell whether its
 * committed request started the publication.
 */
export async function startCommittedPublicationWorkflow(
  releasePublicationId: string,
): Promise<void> {
  try {
    await getWorkshopWorkflowDispatchService().dispatch({
      kind: 'publication',
      releasePublicationId,
    });
  } catch (error) {
    throw new WorkshopMutationOutcomeUnknownError(error);
  }
}
