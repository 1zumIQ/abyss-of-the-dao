'use client';

import { WorkshopPreviewImportError } from '@daoyuan/previewer/workshop/client/errors';
import {
  formatWorkshopLocalPreviewFailureDetails,
  type WorkshopLocalPreviewFailureDetails,
} from '@daoyuan/previewer/workshop/client/tavern-diagnostics';
import {
  reportWorkshopClientFailure,
  workshopClientFailureDetails,
} from '@daoyuan/workshop-observability/browser-reporter';

import {
  classifyWorkshopPreviewFailure,
  type WorkshopPreviewFailureUi,
  type WorkshopPreviewUiError,
} from './failure-policy';

/**
 * Reports a failed Local Preview action when its class is reported, and
 * returns how to present it; null for an action a newer one replaced. A
 * failure its owner reported first, such as a Registry load or a download,
 * keeps that one event, and the presented details are the ones it carries.
 */
export function reportWorkshopPreviewFailure(
  error: unknown,
  operation: string,
): WorkshopPreviewFailureUi | null {
  const { ui, report } = classifyWorkshopPreviewFailure(error);
  if (ui === null) return null;
  // The import step is context; the failure is the one it met.
  const failure = report?.error ?? (error instanceof WorkshopPreviewImportError ? error.cause : error);
  const context = {
    ...(ui.error.failureId ? { failureId: ui.error.failureId } : {}),
    subsystem: ui.target === 'registry' ? 'registry' : 'session',
    operation: `local_preview_${operation}`,
    retryable: ui.error.retryable,
    ...(report !== null
      ? { errorProjection: report.projection }
      : ui.error.stage === null ? {} : { stage: ui.error.stage }),
    ...(report?.outcome === undefined ? {} : { outcome: report.outcome }),
  } as const;
  if (report !== null) reportWorkshopClientFailure(error, context, { capture: report.error });
  const details = workshopClientFailureDetails(failure, context);
  return { ...ui, error: { ...ui.error, details } };
}

/** The copyable report of one presented failure: its recorded facts and the subject Local Preview knows. */
export function workshopPreviewUiFailureDetails(
  error: WorkshopPreviewUiError,
): WorkshopLocalPreviewFailureDetails {
  return {
    ...(error.details ?? { failureId: error.failureId, stage: error.stage }),
    code: error.details?.code ?? error.code,
    ...(error.packageId === undefined
      ? {}
      : { packageId: error.packageId, entryId: error.entryId ?? null }),
    profileViolation: error.profileViolation ?? null,
    ...(error.evidence === undefined ? {} : { evidence: error.evidence }),
    ...(error.evidenceOmission === undefined ? {} : { evidenceOmission: error.evidenceOmission }),
  };
}

/**
 * Reports a failed detail read, wherever it failed, and returns what its panel
 * copies; null when a newer read replaced it. A failure the session already
 * reported keeps that one record.
 */
export function reportWorkshopPreviewDetailFailure(error: unknown): string | null {
  const failure = reportWorkshopPreviewFailure(error, 'detail');
  return failure === null
    ? null
    : formatWorkshopLocalPreviewFailureDetails([workshopPreviewUiFailureDetails(failure.error)]);
}
