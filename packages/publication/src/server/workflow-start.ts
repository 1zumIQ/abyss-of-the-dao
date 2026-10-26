import 'server-only';

import type { WorkshopWorkflowDispatchService } from '@daoyuan/workflow-dispatch/server';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';

/** Starts the Workflow for a publication whose ready attempt has already committed. */
export type CommittedPublicationWorkflowStarter = (
  releasePublicationId: string,
) => Promise<void>;

/**
 * Dispatch claims, failure settlement, and later recovery are durable, so a
 * failure here only means the caller cannot tell whether its committed
 * request started the publication.
 */
export function createCommittedPublicationWorkflowStarter(
  dispatchService: () => Pick<WorkshopWorkflowDispatchService, 'dispatch'>,
): CommittedPublicationWorkflowStarter {
  return async (releasePublicationId) => {
    try {
      await dispatchService().dispatch({
        kind: 'publication',
        releasePublicationId,
      });
    } catch (error) {
      throw new WorkshopMutationOutcomeUnknownError(error);
    }
  };
}
