import 'server-only';

import {
  createScriptReviewAnalysisReader,
  type ScriptReviewAnalysisFacts,
} from '@daoyuan/script-review/server/analysis-read';
import { createDrizzleScriptReviewDecisionEvidencePersistence } from '@daoyuan/script-review/server/drizzle-evidence-persistence';
import { createDrizzleScriptReviewAttemptPersistence } from '@daoyuan/script-review/server/drizzle-persistence';
import type { ScriptReviewReportReader } from '@daoyuan/script-review/server/report-storage';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { createWorkshopBlobReadPlatform } from '#workshop/provider/blob-read';

const reader = createScriptReviewAnalysisReader({
  attempts: createDrizzleScriptReviewAttemptPersistence(),
  evidence: createDrizzleScriptReviewDecisionEvidencePersistence(),
  onUnavailable(error, { part, attemptId, submissionId }) {
    reportWorkshopFailure(error, {
      level: 'warning',
      boundary: 'next-request',
      subsystem: 'script_review',
      operation: part === 'report' ? 'read_script_review_report' : 'read_script_review_facts',
      stage: part,
      ...(attemptId === undefined ? {} : { actionId: attemptId }),
      workItemId: submissionId,
    });
  },
});

/** The analysis facts of a submission whose Review access the caller authorized, in its read transaction. */
export const readWorkshopScriptReviewAnalysisFacts = reader.readFacts;

// Bound per read, so a misconfigured bucket makes only a recorded report unavailable.
const privateReports: ScriptReviewReportReader = Object.freeze({
  get: (pathname, options) => createWorkshopBlobReadPlatform().privateStore.get(pathname, options),
});

/** Reads and verifies the facts' report from the private bucket after the read transaction. */
export function presentWorkshopScriptReviewAnalysis(facts: ScriptReviewAnalysisFacts) {
  return reader.present(facts, privateReports);
}
