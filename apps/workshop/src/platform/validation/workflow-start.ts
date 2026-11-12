import 'server-only';

import { isValidationWorkflowStartPending } from '@daoyuan/validation/server/workflow-start';
import { startWorkshopWorkflow, type WorkshopWorkflowBindings } from '#workshop/provider/workflow-start';
import { withWorkshopDb } from '@/platform/database';

/** Starts the current, unexpired validation run after admission commits. */
export async function startWorkshopValidation(
  validationRunId: string,
  environment: Readonly<Record<string, string | undefined>>,
  bindings?: WorkshopWorkflowBindings,
): Promise<void> {
  if (await isValidationWorkflowStartPending(withWorkshopDb, validationRunId, environment)) {
    await startWorkshopWorkflow({ kind: 'validation', validationRunId }, bindings);
  }
}
