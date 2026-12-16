import 'server-only';

import {
  createScriptReviewAnalysisReader,
  type ScriptReviewAnalysisFacts,
} from '@daoyuan/script-review/server/analysis-read';
import { createDrizzleScriptReviewDecisionEvidencePersistence } from '@daoyuan/script-review/server/drizzle-evidence-persistence';
import { createDrizzleScriptReviewAttemptPersistence } from '@daoyuan/script-review/server/drizzle-persistence';
import {
  ScriptReviewReportIntegrityError,
  type ScriptReviewReportReader,
} from '@daoyuan/script-review/server/report-storage';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { createWorkshopBlobReadPlatform } from '#workshop/provider/blob-read';
import { createEntryContentResolver } from '@daoyuan/assets/server/entry-content-read-operations';
import { workshopSubmissionReplacementOriginals } from '@/platform/replacements/runtime';

const reader = createScriptReviewAnalysisReader({
  attempts: createDrizzleScriptReviewAttemptPersistence({
    entryContent: (packageRecordId) => createEntryContentResolver({
      privateStore: createWorkshopBlobReadPlatform().privateStore,
      packageRecordId,
    }),
    replacementOriginals: workshopSubmissionReplacementOriginals,
  }),
  evidence: createDrizzleScriptReviewDecisionEvidencePersistence(),
  onReportUnavailable(error, attempt) {
    reportWorkshopFailure(error, {
      level: 'warning',
      boundary: 'next-request',
      subsystem: 'script_review',
      operation: 'read_script_review_report',
      actionId: attempt.attemptId,
      workItemId: attempt.submissionId,
      errorProjection: error instanceof ScriptReviewReportIntegrityError
        ? { kind: 'ScriptReviewReportIntegrityError', code: error.code }
        : { kind: 'UnknownFailure' },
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
