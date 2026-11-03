import 'server-only';

import { createDrizzleScriptReviewAttemptPersistence } from '@daoyuan/script-review/server/drizzle-persistence';
import { createScriptReviewRetry } from '@daoyuan/script-review/server/retry';
import { getWorkshopWorkflowDispatchService } from '@/platform/workflow-dispatch/runtime';

/** An administrator's retry of a failed analysis, dispatched after its admission commits. */
export const retryWorkshopScriptReview = createScriptReviewRetry({
  persistence: createDrizzleScriptReviewAttemptPersistence(),
  dispatch: (attemptId) => getWorkshopWorkflowDispatchService().dispatch({ kind: 'script_review', attemptId }),
});
