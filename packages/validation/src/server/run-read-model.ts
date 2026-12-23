import 'server-only';

import { validationRunStaleReasons, type ValidationRunReadModelV1 } from '@daoyuan/validation/domain';

import type { PersistedValidationRunRead } from './persistence';

/** Projects a verified run against the ruleset and catalog current now. */
export function projectPersistedValidationRun(
  run: PersistedValidationRunRead,
  current: Readonly<{
    rulesetVersion: string;
    catalogHash: string;
  }>,
): ValidationRunReadModelV1 {
  const staleReasons = validationRunStaleReasons(run, {
    ...current,
    revision: run.currentRevision,
    editable: run.currentWorkflowStatus === 'draft' && !run.draftFrozen,
  });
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
  };
  switch (run.status) {
    case 'queued':
      return { ...identity, status: run.status, canSubmit: false };
    case 'running':
      return { ...identity, status: run.status, startedAt: run.startedAt.toISOString(), canSubmit: false };
    case 'failed':
      return {
        ...identity,
        status: run.status,
        startedAt: run.startedAt?.toISOString() ?? null,
        failedAt: run.completedAt.toISOString(),
        report: run.report,
        canSubmit: false,
      };
    case 'completed':
      return {
        ...identity,
        status: run.status,
        startedAt: run.startedAt.toISOString(),
        completedAt: run.completedAt.toISOString(),
        report: run.report,
        canSubmit: run.report.summary.gate === 'passed' && !identity.isStale,
      };
  }
}
