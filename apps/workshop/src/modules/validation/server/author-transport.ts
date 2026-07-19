import 'server-only';

import {
  workshopAuthorSubmitDraftOutcomeTransportSchemaV1,
  workshopAuthorValidationRunTransportSchemaV1,
  type SubmitDraftOutcomeV1,
  type ValidationExecutionReportDataV1,
  type ValidationRunReadModelV1,
  type WorkshopAuthorSubmitDraftOutcomeTransportV1,
  type WorkshopAuthorValidationRunTransportV1,
} from '@/modules/validation/domain';

type AuthorValidationPurpose = WorkshopAuthorValidationRunTransportV1['purpose'];

function identity(input: Readonly<{
  purpose: AuthorValidationPurpose;
  validationRunId: string;
  revision: number;
  rulesetVersion: string;
  staleReasons: ValidationRunReadModelV1['staleReasons'];
  isStale: boolean;
}>) {
  return {
    purpose: input.purpose,
    validationRunId: input.validationRunId,
    revision: input.revision,
    rulesetVersion: input.rulesetVersion,
    matchesDraftRevision: !input.staleReasons.includes('revision_changed'),
    staleReasons: input.staleReasons,
    isStale: input.isStale,
  } as const;
}

export function projectWorkshopAuthorValidationRunTransport(
  run: ValidationRunReadModelV1,
  purpose: AuthorValidationPurpose = 'draft_gate',
): WorkshopAuthorValidationRunTransportV1 {
  const visibleIdentity = identity({
    purpose,
    validationRunId: run.validationRunId,
    revision: run.revision,
    rulesetVersion: run.rulesetVersion,
    staleReasons: run.staleReasons,
    isStale: run.isStale,
  });
  if (run.status === 'queued' || run.status === 'running') {
    return workshopAuthorValidationRunTransportSchemaV1.parse({
      ...visibleIdentity,
      status: run.status,
      canSubmit: false,
    });
  }
  if (run.status === 'failed') {
    return workshopAuthorValidationRunTransportSchemaV1.parse({
      ...visibleIdentity,
      status: 'failed',
      failure: run.report.failure,
      canSubmit: false,
    });
  }
  return workshopAuthorValidationRunTransportSchemaV1.parse({
    ...visibleIdentity,
    status: 'completed',
    summary: run.report.summary,
    canSubmit: purpose === 'submission_evidence' ? false : run.canSubmit,
  });
}

function projectReport(
  report: ValidationExecutionReportDataV1,
  purpose: AuthorValidationPurpose,
): WorkshopAuthorValidationRunTransportV1 {
  const visibleIdentity = identity({
    purpose,
    validationRunId: report.validationRunId,
    revision: report.revision,
    rulesetVersion: report.rulesetVersion,
    staleReasons: [],
    isStale: false,
  });
  if (report.status === 'failed') {
    return workshopAuthorValidationRunTransportSchemaV1.parse({
      ...visibleIdentity,
      status: 'failed',
      failure: report.failure,
      canSubmit: false,
    });
  }
  return workshopAuthorValidationRunTransportSchemaV1.parse({
    ...visibleIdentity,
    status: 'completed',
    summary: report.summary,
    canSubmit: purpose === 'draft_gate' && report.summary.gate === 'passed',
  });
}

export function projectWorkshopAuthorSubmitDraftOutcomeTransport(
  outcome: SubmitDraftOutcomeV1,
): WorkshopAuthorSubmitDraftOutcomeTransportV1 {
  if (outcome.outcome === 'validation_pending') {
    return workshopAuthorSubmitDraftOutcomeTransportSchemaV1.parse({
      outcome: outcome.outcome,
      validation: projectWorkshopAuthorValidationRunTransport(outcome.run),
    });
  }
  const purpose = outcome.outcome === 'submitted'
    ? 'submission_evidence' as const
    : 'draft_gate' as const;
  const validation = projectReport(outcome.report, purpose);
  if (outcome.outcome !== 'submitted') {
    return workshopAuthorSubmitDraftOutcomeTransportSchemaV1.parse({
      outcome: outcome.outcome,
      validation,
    });
  }
  return workshopAuthorSubmitDraftOutcomeTransportSchemaV1.parse({
    outcome: outcome.outcome,
    submission: {
      submissionId: outcome.submission.submissionId,
      version: outcome.submission.version,
      workItemStatus: outcome.submission.workItemStatus,
      submittedAt: outcome.submission.submittedAt,
      changed: outcome.submission.changed,
    },
    validation,
  });
}
