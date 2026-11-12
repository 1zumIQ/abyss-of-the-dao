import 'server-only';

import { createDrizzleScriptReviewAttemptPersistence } from '@daoyuan/script-review/server/drizzle-persistence';
import { createScriptReviewRetry } from '@daoyuan/script-review/server/retry';

import { startWorkshopScriptReview } from './workflow-start';

/** An administrator's retry of a failed analysis, started after its admission commits. */
export const retryWorkshopScriptReview = createScriptReviewRetry({
  persistence: createDrizzleScriptReviewAttemptPersistence(),
  start: startWorkshopScriptReview,
});
