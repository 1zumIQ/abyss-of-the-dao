import 'server-only';

import {
  workshopAuthorSubmitDraftOutcomeTransportSchemaV1,
  workshopAuthorValidationRunTransportSchemaV1,
  type SubmitDraftOutcomeV1,
  type ValidationExecutionReportDataV1,
  type ValidationRunReadModelV1,
  type WorkshopAuthorSubmitDraftOutcomeTransportV1,
  type WorkshopAuthorValidationRunTransportV1,
} from '@daoyuan/validation/domain';

type AuthorValidationPurpose = WorkshopAuthorValidationRunTransportV1['purpose'];

function visibleValidation(
  source: ValidationRunReadModelV1 | ValidationExecutionReportDataV1,
  purpose: AuthorValidationPurpose,
) {
  const staleReasons = 'staleReasons' in source ? source.staleReasons : [];
  const identity = {
    purpose,
    validationRunId: source.validationRunId,
    revision: source.revision,
    rulesetVersion: source.rulesetVersion,
    matchesDraftRevision: !staleReasons.includes('revision_changed'),
    staleReasons,
    isStale: 'isStale' in source && source.isStale,
  };
  if (source.status === 'queued' || source.status === 'running') {
    return { ...identity, status: source.status, canSubmit: false };
  }
  const report = 'report' in source ? source.report : source;
  if (report.status === 'failed') {
    return { ...identity, status: report.status, failure: report.failure, canSubmit: false };
  }
  return {
    ...identity,
    status: report.status,
    summary: report.summary,
    canSubmit: purpose === 'draft_gate' && ('canSubmit' in source ? source.canSubmit : report.summary.gate === 'passed'),
  };
}

export function projectWorkshopAuthorValidationRunTransport(
  run: ValidationRunReadModelV1,
  purpose: AuthorValidationPurpose = 'draft_gate',
): WorkshopAuthorValidationRunTransportV1 {
  return workshopAuthorValidationRunTransportSchemaV1.parse(visibleValidation(run, purpose));
}

export function projectWorkshopAuthorSubmitDraftOutcomeTransport(
  outcome: SubmitDraftOutcomeV1,
): WorkshopAuthorSubmitDraftOutcomeTransportV1 {
  const submitted = outcome.outcome === 'submitted';
  return workshopAuthorSubmitDraftOutcomeTransportSchemaV1.parse({
    outcome: outcome.outcome,
    ...(submitted && { submission: outcome.submission }),
    validation: visibleValidation(
      outcome.outcome === 'validation_pending' ? outcome.run : outcome.report,
      submitted ? 'submission_evidence' : 'draft_gate',
    ),
  });
}
