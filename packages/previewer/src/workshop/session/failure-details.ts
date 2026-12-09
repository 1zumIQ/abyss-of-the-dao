'use client';

import type { WorkshopLocalPreviewFailureDetails } from '@daoyuan/previewer/workshop/client/tavern-diagnostics';

import type { WorkshopPreviewUiError } from './failure-policy';

/**
 * The copyable facts of one presented failure. The same disposition feeds the
 * notice, this report and the remote event, so they cannot disagree on its
 * code, reason or subject.
 */
export function workshopPreviewUiFailureDetails(
  error: WorkshopPreviewUiError,
  operation?: string,
): WorkshopLocalPreviewFailureDetails {
  return {
    failureId: error.failureId,
    code: error.diagnosticCode ?? error.code,
    stage: error.stage,
    ...(operation === undefined ? {} : { operation }),
    ...(error.reason === undefined ? {} : { reason: error.reason }),
    ...(error.packageId === undefined
      ? {}
      : { packageId: error.packageId, entryId: error.entryId ?? null }),
    profileViolation: error.profileViolation ?? null,
    ...(error.occurredAt === undefined ? {} : { occurredAt: error.occurredAt }),
    ...(error.upload === undefined ? {} : { upload: error.upload }),
    ...(error.evidence === undefined ? {} : { evidence: error.evidence }),
    ...(error.evidenceOmission === undefined ? {} : { evidenceOmission: error.evidenceOmission }),
  };
}
