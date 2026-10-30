import 'server-only';

import { createDrizzleScriptReviewReportCleanupParticipant } from '@daoyuan/script-review/server/report-cleanup-participant';

/**
 * Script Review joins an unpublished package's deletion to hand its recorded
 * report objects to the report cleanup lane before the cascade removes their
 * attempts. It touches only the database.
 */
export const workshopScriptReviewPackageDeletionParticipant = createDrizzleScriptReviewReportCleanupParticipant();
