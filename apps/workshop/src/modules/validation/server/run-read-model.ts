import 'server-only';

import {
  validationRunReadModelSchemaV1,
  WorkshopValidationError,
  type ValidationRunReadModelV1,
} from '@/modules/validation/domain';

import type { PersistedValidationRunRead } from './persistence';

function requireDate(value: Date | null, field: string): Date {
  if (value === null || Number.isNaN(value.getTime())) {
    throw new WorkshopValidationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      `Persisted Workshop validation ${field} is invalid`,
    );
  }
  return value;
}

export function projectPersistedValidationRun(
  run: PersistedValidationRunRead,
  current: Readonly<{
    rulesetVersion: string;
    catalogHash: string;
  }>,
): ValidationRunReadModelV1 {
  const staleReasons: Array<
    'revision_changed' | 'ruleset_changed' | 'catalog_changed' | 'workflow_not_editable'
  > = [];
  if (run.currentRevision !== run.revision) staleReasons.push('revision_changed');
  if (run.rulesetVersion !== current.rulesetVersion) {
    staleReasons.push('ruleset_changed');
  }
  if (run.catalogHash !== current.catalogHash) staleReasons.push('catalog_changed');
  if (run.currentWorkflowStatus !== 'draft' || run.draftFrozen) {
    staleReasons.push('workflow_not_editable');
  }

  const identity = {
    validationRunId: run.validationRunId,
    snapshotId: run.snapshotId,
    draftId: run.draftId,
    revision: run.revision,
    snapshotHash: run.snapshotHash,
    catalogHash: run.catalogHash,
    rulesetVersion: run.rulesetVersion,
    staleReasons,
    isStale: staleReasons.length > 0,
    queuedAt: run.createdAt.toISOString(),
  } as const;

  if (run.status === 'queued') {
    return validationRunReadModelSchemaV1.parse({
      ...identity,
      status: 'queued',
      canSubmit: false,
    });
  }

  if (run.status === 'running') {
    return validationRunReadModelSchemaV1.parse({
      ...identity,
      status: 'running',
      startedAt: requireDate(run.startedAt, 'start time').toISOString(),
      canSubmit: false,
    });
  }

  const report = run.report;
  if (report === null || report.status !== run.status) {
    throw new WorkshopValidationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'Persisted Workshop validation report does not match its run state',
    );
  }
  const completedAt = requireDate(run.completedAt, 'completion time').toISOString();
  if (run.status === 'failed') {
    if (report.status !== 'failed') {
      throw new WorkshopValidationError(
        'VALIDATION_INFRASTRUCTURE_FAILED',
        'Persisted Workshop validation failure report is invalid',
      );
    }
    const workflowStartFailed = report.failure.code === 'workflow_start_failed';
    if (workflowStartFailed !== (run.startedAt === null)) {
      throw new WorkshopValidationError(
        'VALIDATION_INFRASTRUCTURE_FAILED',
        'Persisted Workshop validation start lifecycle is inconsistent',
      );
    }
    return validationRunReadModelSchemaV1.parse({
      ...identity,
      status: 'failed',
      startedAt: run.startedAt === null ? null : run.startedAt.toISOString(),
      failedAt: completedAt,
      report,
      canSubmit: false,
    });
  }
  if (report.status !== 'completed') {
    throw new WorkshopValidationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'Persisted Workshop validation completion report is invalid',
    );
  }
  return validationRunReadModelSchemaV1.parse({
    ...identity,
    status: 'completed',
    startedAt: requireDate(run.startedAt, 'start time').toISOString(),
    completedAt,
    report,
    canSubmit: report.summary.gate === 'passed' && staleReasons.length === 0,
  });
}
