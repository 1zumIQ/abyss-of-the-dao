import { createFailureId } from '@daoyuan/monitoring/failure-reference';
import { claimFailureRecord, recordedFailureId } from '@daoyuan/monitoring/recorded-failures';

/**
 * Records a caught Worker failure and returns its failure ID, which the page
 * reuses when it reports the same failure.
 */
export type WorkshopPreviewWorkerFailureReporter = (
  error: unknown,
  context: Readonly<{ subsystem: 'session'; operation: string }>,
) => string;

/**
 * The preview Worker's own record: one Console line per error. The page holds
 * the consented remote reporter, so this realm sends nothing, and it does not
 * load the page's reporter, which runs on Effect.
 */
export const recordWorkshopPreviewWorkerFailure: WorkshopPreviewWorkerFailureReporter = (
  error,
  { subsystem, operation },
) => {
  const failureId = createFailureId();
  if (!claimFailureRecord(error, failureId)) return recordedFailureId(error) ?? failureId;
  console.error(`[DaoYuan Workshop] ${subsystem}.${operation} failed (${failureId})`, error);
  return failureId;
};
