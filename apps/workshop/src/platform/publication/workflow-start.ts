import 'server-only';

import type { PublicationWorkflowStartTarget } from '@daoyuan/publication/domain/attempt';
import { readPendingPublicationAttempt } from '@daoyuan/publication/server/workflow-attempt';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';

import { startWorkshopWorkflow, type WorkshopWorkflowBindings } from '#workshop/provider/workflow-start';
import { withWorkshopDb } from '@/platform/database';

export async function startCommittedPublicationWorkflow(
  target: PublicationWorkflowStartTarget,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  bindings?: WorkshopWorkflowBindings,
): Promise<void> {
  try {
    const pending = await withWorkshopDb((database) => readPendingPublicationAttempt(database, target), environment);
    if (!pending) return;
    if (environment.DAOYUAN_ENVIRONMENT === 'development') {
      const [{ createWorkshopPublicationReconciliationService }, { registryPublicationHandoff }] = await Promise.all([
        import('@daoyuan/publication/server/workflow-reconciliation'),
        import('@daoyuan/registry/server/publication/handoff'),
      ]);
      const publication = createWorkshopPublicationReconciliationService(
        'development',
        (operation) => withWorkshopDb((database) => database.transaction(operation), environment),
        registryPublicationHandoff,
      );
      await publication.settleTerminal({ ...pending, attemptStatus: 'pending' }, 'development_unsupported');
      return;
    }
    await startWorkshopWorkflow({ kind: 'publication', ...pending }, bindings);
  } catch (error) {
    throw new WorkshopMutationOutcomeUnknownError(error);
  }
}
