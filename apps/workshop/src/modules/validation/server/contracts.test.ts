import { describe, expect, it } from 'vitest';

import {
  MAX_VALIDATION_REPORT_FINDINGS,
  getValidationRunCommandSchemaV1,
  submitDraftCommandSchemaV1,
  submitDraftOutcomeSchemaV1,
  validateDraftCommandSchemaV1,
  validationExecutionReportDataSchemaV1,
  validationRunReadModelSchemaV1,
  validationRunResponseSchemaV1,
  validationSnapshotDataSchemaV2,
} from '@/modules/validation/domain';

import { encodeValidationSnapshot } from './canonical';
import { createValidValidationSnapshot, validationTestIds } from './test-fixtures';

describe('validation domain contracts', () => {
  it('freezes validated Draft, catalog, lineage, and source facts', () => {
    const snapshot = createValidValidationSnapshot();
    expect(validationSnapshotDataSchemaV2.parse(snapshot)).toEqual(snapshot);
    expect(validationSnapshotDataSchemaV2.parse({
      ...snapshot,
      pathname: '/private',
    })).toEqual(snapshot);
    expect(validationSnapshotDataSchemaV2.safeParse({
      ...snapshot,
      draft: { ...snapshot.draft, schemaVersion: 3 },
    }).success).toBe(false);
    expect(validationSnapshotDataSchemaV2.safeParse({
      ...snapshot,
      trustedCatalog: { ...snapshot.trustedCatalog, schemaVersion: 2 },
    }).success).toBe(false);
    expect(validationSnapshotDataSchemaV2.safeParse({
      ...snapshot,
      trustedCatalog: { ...snapshot.trustedCatalog, schemaVersion: 99 },
    }).success).toBe(false);

    const draft = {
      ...snapshot.draft,
      data: {
        ...snapshot.draft.data,
        assets: {
          [validationTestIds.assetId]: {
            label: 'Snow',
            path: 'assets/snow.webp',
            blobId: `sha256:${'d'.repeat(64)}`,
            source: {
              kind: 'draft_private' as const,
              privateObjectId: validationTestIds.privateObjectId,
              blobId: `sha256:${'d'.repeat(64)}`,
            },
          },
        },
      },
    };
    expect(validationSnapshotDataSchemaV2.safeParse({ ...snapshot, draft }).success).toBe(false);
  });

  it('normalizes same-version validate and submit command envelopes', () => {
    const command = {
      schemaVersion: 1,
      data: { draftId: validationTestIds.draftId, expectedRevision: 7 },
    };
    expect(validateDraftCommandSchemaV1.parse(command)).toEqual(command);
    expect(submitDraftCommandSchemaV1.parse(command)).toEqual(command);
    expect(validateDraftCommandSchemaV1.parse({
      ...command,
      envelopeExtension: true,
      data: { ...command.data, snapshotHash: 'client-claimed' },
    })).toEqual(command);
    expect(validateDraftCommandSchemaV1.safeParse({
      ...command,
      schemaVersion: 2,
    }).success).toBe(false);
  });

  it('normalizes a same-version validation-run read command', () => {
    const command = {
      schemaVersion: 1,
      data: { validationRunId: validationTestIds.validationRunId },
    };
    expect(getValidationRunCommandSchemaV1.parse(command)).toEqual(command);
    expect(getValidationRunCommandSchemaV1.parse({
      ...command,
      data: { ...command.data, draftId: validationTestIds.draftId },
    })).toEqual(command);
    expect(getValidationRunCommandSchemaV1.safeParse({
      ...command,
      schemaVersion: 2,
    }).success).toBe(false);
  });

  it('models queued and running progress without a fabricated terminal report', () => {
    const snapshot = createValidValidationSnapshot();
    const { snapshotHash } = encodeValidationSnapshot(snapshot);
    const identity = {
      validationRunId: validationTestIds.validationRunId,
      snapshotId: validationTestIds.snapshotId,
      draftId: snapshot.draftId,
      revision: snapshot.revision,
      snapshotHash,
      catalogHash: snapshot.catalogHash,
      rulesetVersion: 'v1',
      staleReasons: [],
      isStale: false,
    };
    expect(validationRunReadModelSchemaV1.safeParse({
      ...identity,
      status: 'queued',
      queuedAt: '2026-07-18T00:00:00.000Z',
      canSubmit: false,
    }).success).toBe(true);
    expect(validationRunResponseSchemaV1.parse({
      schemaVersion: 1,
      additiveEnvelopeField: true,
      data: {
        ...identity,
        status: 'queued',
        queuedAt: '2026-07-18T00:00:00.000Z',
        canSubmit: false,
        additiveDataField: true,
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        ...identity,
        status: 'queued',
        queuedAt: '2026-07-18T00:00:00.000Z',
        canSubmit: false,
      },
    });
    expect(validationRunResponseSchemaV1.safeParse({
      schemaVersion: 2,
      data: {
        ...identity,
        status: 'queued',
        queuedAt: '2026-07-18T00:00:00.000Z',
        canSubmit: false,
      },
    }).success).toBe(false);
    expect(validationRunReadModelSchemaV1.safeParse({
      ...identity,
      status: 'running',
      queuedAt: '2026-07-18T00:00:00.000Z',
      startedAt: '2026-07-18T00:00:01.000Z',
      canSubmit: false,
    }).success).toBe(true);
    expect(validationRunReadModelSchemaV1.safeParse({
      ...identity,
      staleReasons: ['catalog_changed'],
      isStale: false,
      status: 'queued',
      queuedAt: '2026-07-18T00:00:00.000Z',
      canSubmit: false,
    }).success).toBe(false);
  });

  it('distinguishes Workflow start failures from started execution failures', () => {
    const snapshot = createValidValidationSnapshot();
    const { snapshotHash } = encodeValidationSnapshot(snapshot);
    const identity = {
      validationRunId: validationTestIds.validationRunId,
      snapshotId: validationTestIds.snapshotId,
      draftId: snapshot.draftId,
      revision: snapshot.revision,
      sourceDraftHash: snapshot.sourceDraftHash,
      snapshotHash,
      catalogHash: snapshot.catalogHash,
      rulesetVersion: 'v1',
    };
    const readIdentity = {
      ...identity,
      staleReasons: [],
      isStale: false,
      queuedAt: '2026-07-18T00:00:00.000Z',
      failedAt: '2026-07-18T00:00:01.000Z',
      canSubmit: false as const,
    };
    const workflowStartReport = {
      ...identity,
      status: 'failed' as const,
      failure: {
        code: 'workflow_start_failed' as const,
        message: 'Validation Workflow could not start',
        retryable: true,
      },
    };
    const executionReport = {
      ...identity,
      status: 'failed' as const,
      failure: {
        code: 'rule_execution_failed' as const,
        message: 'Validation rule execution failed',
        retryable: true,
      },
    };

    expect(validationExecutionReportDataSchemaV1.safeParse(
      workflowStartReport,
    ).success).toBe(true);
    expect(validationRunReadModelSchemaV1.safeParse({
      ...readIdentity,
      status: 'failed',
      startedAt: null,
      report: workflowStartReport,
    }).success).toBe(true);
    expect(validationRunReadModelSchemaV1.safeParse({
      ...readIdentity,
      status: 'failed',
      startedAt: '2026-07-18T00:00:00.500Z',
      report: workflowStartReport,
    }).success).toBe(false);
    expect(validationRunReadModelSchemaV1.safeParse({
      ...readIdentity,
      status: 'failed',
      startedAt: null,
      report: executionReport,
    }).success).toBe(false);
    expect(validationRunReadModelSchemaV1.safeParse({
      ...readIdentity,
      status: 'failed',
      startedAt: '2026-07-18T00:00:00.500Z',
      report: executionReport,
    }).success).toBe(true);
  });

  it('bounds immutable report findings', () => {
    const snapshot = createValidValidationSnapshot();
    const { snapshotHash } = encodeValidationSnapshot(snapshot);
    const finding = {
      source: 'validation' as const,
      ruleId: 'test.rule',
      ruleVersion: '1',
      code: 'invalid',
      severity: 'error' as const,
      message: 'Invalid',
      locator: { area: 'package' as const, target: { kind: 'package' as const } },
      relatedLocators: [],
    };
    expect(validationExecutionReportDataSchemaV1.safeParse({
      validationRunId: validationTestIds.validationRunId,
      snapshotId: validationTestIds.snapshotId,
      draftId: snapshot.draftId,
      revision: snapshot.revision,
      sourceDraftHash: snapshot.sourceDraftHash,
      snapshotHash,
      catalogHash: snapshot.catalogHash,
      rulesetVersion: 'v1',
      status: 'completed',
      findings: Array.from({ length: MAX_VALIDATION_REPORT_FINDINGS + 1 }, () => finding),
      summary: {
        errorCount: MAX_VALIDATION_REPORT_FINDINGS + 1,
        warningCount: 0,
        infoCount: 0,
        gate: 'blocked',
      },
    }).success).toBe(false);
  });

  it('models every submit result as a strict terminal or pending outcome', () => {
    const snapshot = createValidValidationSnapshot();
    const { snapshotHash } = encodeValidationSnapshot(snapshot);
    const reportIdentity = {
      validationRunId: validationTestIds.validationRunId,
      snapshotId: validationTestIds.snapshotId,
      draftId: snapshot.draftId,
      revision: snapshot.revision,
      sourceDraftHash: snapshot.sourceDraftHash,
      snapshotHash,
      catalogHash: snapshot.catalogHash,
      rulesetVersion: 'v1',
    };
    const passingReport = {
      ...reportIdentity,
      status: 'completed' as const,
      findings: [],
      summary: {
        errorCount: 0,
        warningCount: 0,
        infoCount: 0,
        gate: 'passed' as const,
      },
    };
    const submission = {
      submissionId: '01890d57-02d8-7cc1-98a1-123456789aa1',
      packageRecordId: snapshot.packageRecordId,
      packageId: snapshot.packageId,
      workItemId: snapshot.workItemId,
      draftId: snapshot.draftId,
      revision: snapshot.revision,
      validationRunId: validationTestIds.validationRunId,
      snapshotHash,
      catalogHash: snapshot.catalogHash,
      rulesetVersion: 'v1',
      reportHash: 'e'.repeat(64),
      contentHash: 'd'.repeat(64),
      version: snapshot.draft.data.version,
      workItemStatus: 'awaiting_review' as const,
      submittedAt: '2026-07-18T00:00:03.000Z',
      changed: true,
    };
    const blockedReport = {
      ...passingReport,
      findings: [{
        source: 'validation' as const,
        ruleId: 'test.rule',
        ruleVersion: '1',
        code: 'invalid',
        severity: 'error' as const,
        message: 'Invalid',
        locator: {
          area: 'package' as const,
          target: { kind: 'package' as const },
        },
        relatedLocators: [],
      }],
      summary: {
        errorCount: 1,
        warningCount: 0,
        infoCount: 0,
        gate: 'blocked' as const,
      },
    };
    const failedReport = {
      ...reportIdentity,
      status: 'failed' as const,
      failure: {
        code: 'rule_execution_timed_out' as const,
        message: 'Rule timed out',
        retryable: true,
      },
    };
    const queuedRun = {
      validationRunId: validationTestIds.validationRunId,
      snapshotId: validationTestIds.snapshotId,
      draftId: snapshot.draftId,
      revision: snapshot.revision,
      snapshotHash,
      catalogHash: snapshot.catalogHash,
      rulesetVersion: 'v1',
      staleReasons: [],
      isStale: false,
      status: 'queued' as const,
      queuedAt: '2026-07-18T00:00:00.000Z',
      canSubmit: false as const,
    };

    expect(submitDraftOutcomeSchemaV1.safeParse({
      outcome: 'submitted',
      submission,
      report: passingReport,
    }).success).toBe(true);
    expect(submitDraftOutcomeSchemaV1.safeParse({
      outcome: 'validation_blocked',
      report: blockedReport,
    }).success).toBe(true);
    expect(submitDraftOutcomeSchemaV1.safeParse({
      outcome: 'validation_failed',
      report: failedReport,
    }).success).toBe(true);
    expect(submitDraftOutcomeSchemaV1.safeParse({
      outcome: 'validation_pending',
      run: queuedRun,
    }).success).toBe(true);

    expect(submitDraftOutcomeSchemaV1.safeParse({
      outcome: 'submitted',
      submission,
      report: blockedReport,
    }).success).toBe(false);
    expect(submitDraftOutcomeSchemaV1.safeParse({
      outcome: 'submitted',
      submission: { ...submission, revision: submission.revision + 1 },
      report: passingReport,
    }).success).toBe(false);
    expect(submitDraftOutcomeSchemaV1.safeParse({
      outcome: 'validation_pending',
      run: {
        ...queuedRun,
        status: 'completed',
        startedAt: '2026-07-18T00:00:01.000Z',
        completedAt: '2026-07-18T00:00:02.000Z',
        report: passingReport,
        canSubmit: true,
      },
    }).success).toBe(false);
    expect(submitDraftOutcomeSchemaV1.safeParse({
      outcome: 'validation_pending',
      run: {
        ...queuedRun,
        staleReasons: ['revision_changed'],
        isStale: true,
      },
    }).success).toBe(false);
    expect(submitDraftOutcomeSchemaV1.parse({
      outcome: 'validation_failed',
      report: failedReport,
      internalReason: 'postgres',
    })).toEqual({
      outcome: 'validation_failed',
      report: failedReport,
    });
  });
});
