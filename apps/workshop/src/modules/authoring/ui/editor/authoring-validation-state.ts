import type {
  WorkshopAuthoringValidationReadModelV1,
} from '@/modules/authoring/domain';
import type {
  ValidationInfrastructureFailureV1,
  WorkshopAuthorValidationRunTransportV1,
} from '@/modules/validation/domain';

type ValidationIdentity = Pick<
  WorkshopAuthoringValidationReadModelV1,
  | 'purpose'
  | 'validationRunId'
  | 'revision'
  | 'rulesetVersion'
  | 'matchesDraftRevision'
  | 'staleReasons'
  | 'isStale'
>;

type CompletedValidation = Extract<
  WorkshopAuthoringValidationReadModelV1,
  { status: 'completed' }
>;

export type AuthoringValidationView =
  | (ValidationIdentity & Readonly<{
      status: 'queued';
      canSubmit: false;
    }>)
  | (ValidationIdentity & Readonly<{
      status: 'running';
      canSubmit: false;
    }>)
  | (ValidationIdentity & Readonly<{
      status: 'completed';
      summary: CompletedValidation['summary'];
      canSubmit: boolean;
    }>)
  | (ValidationIdentity & Readonly<{
      status: 'failed';
      failure: ValidationInfrastructureFailureV1;
      canSubmit: false;
    }>);

export type AuthoringValidationResult = Readonly<{
  validation: AuthoringValidationView;
}>;

export function validationViewFromEditor(
  validation: WorkshopAuthoringValidationReadModelV1 | null,
): AuthoringValidationView | null {
  return validation;
}

export function authoringValidationFromRun(
  run: WorkshopAuthorValidationRunTransportV1,
): AuthoringValidationResult {
  const identity: ValidationIdentity = {
    purpose: run.purpose,
    validationRunId: run.validationRunId,
    revision: run.revision,
    rulesetVersion: run.rulesetVersion,
    matchesDraftRevision: run.matchesDraftRevision,
    staleReasons: run.staleReasons,
    isStale: run.isStale,
  };
  if (run.status === 'queued' || run.status === 'running') {
    return {
      validation: { ...identity, status: run.status, canSubmit: false },
    };
  }
  if (run.status === 'failed') {
    return {
      validation: {
        ...identity,
        status: 'failed',
        failure: run.failure,
        canSubmit: false,
      },
    };
  }
  return {
    validation: {
      ...identity,
      status: 'completed',
      summary: run.summary,
      canSubmit: run.canSubmit,
    },
  };
}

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

export function authoringValidationStaleReasons(
  validation: AuthoringValidationView | null,
  currentRevision: number,
): AuthoringValidationView['staleReasons'] {
  if (!validation || validation.purpose !== 'draft_gate') return [];
  if (
    validation.revision === currentRevision
    || validation.staleReasons.includes('revision_changed')
  ) return validation.staleReasons;
  return ['revision_changed', ...validation.staleReasons];
}
