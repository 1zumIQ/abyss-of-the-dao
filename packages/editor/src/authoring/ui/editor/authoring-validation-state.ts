import type { WorkshopAuthorValidationRunTransportV1 } from '@daoyuan/validation/domain';

/** The editor shows a run as the transport states it, whichever read supplied it. */
export type AuthoringValidationView = WorkshopAuthorValidationRunTransportV1;

export function isAuthoringValidationCurrent(
  validation: AuthoringValidationView | null,
  currentRevision: number,
): boolean {
  return validation?.status === 'completed'
    && validation.revision === currentRevision
    && validation.matchesDraftRevision
    && (validation.purpose === 'submission_evidence' || !validation.isStale);
}

/** True while the draft's own validation run is still queued or executing. */
export function isAuthoringValidationRunActive(
  validation: AuthoringValidationView | null,
): validation is Extract<AuthoringValidationView, { status: 'queued' } | { status: 'running' }> {
  return validation?.purpose === 'draft_gate'
    && (validation.status === 'queued' || validation.status === 'running');
}

export function isAuthoringValidationStale(
  validation: AuthoringValidationView | null,
  currentRevision: number,
): boolean {
  return validation?.purpose === 'draft_gate'
    && (
      validation.revision !== currentRevision
      || !validation.matchesDraftRevision
      || validation.isStale
    );
}
