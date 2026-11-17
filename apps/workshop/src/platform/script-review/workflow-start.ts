import 'server-only';

import { isScriptReviewAttemptPending } from '@daoyuan/script-review/server/drizzle-persistence';
import { startWorkshopWorkflow, type WorkshopWorkflowBindings } from '#workshop/provider/workflow-start';
import { withWorkshopDb } from '@/platform/database';

/** Starts the current pending attempt after admission has committed. */
export async function startWorkshopScriptReview(
  attemptId: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  bindings?: WorkshopWorkflowBindings,
): Promise<void> {
  const pending = await withWorkshopDb(
    (database) => isScriptReviewAttemptPending(database, attemptId),
    environment,
  );
  if (pending) await startWorkshopWorkflow({ kind: 'script_review', attemptId }, bindings);
}
