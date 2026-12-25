import { describe, expect, it } from 'vitest';

import {
  MAX_VALIDATION_REPORT_FINDINGS,
  submitDraftCommandSchemaV1,
  validateDraftCommandSchemaV1,
  validationExecutionReportDataSchemaV1,
} from '@daoyuan/validation/domain';
import {
  validationSnapshotDataSchemaV3,
} from '@daoyuan/domain/submission/validation-snapshot';

import { encodeValidationSnapshotFixture } from '@daoyuan/validation/testing/static-catalog';
import { createValidStoredValidationSnapshot, createValidValidationSnapshot, validationTestIds } from '@daoyuan/domain/submission/testing/validation-fixtures';

describe('validation domain contracts', () => {
  it('freezes validated Draft, catalog, lineage, and source facts', () => {
    const snapshot = createValidValidationSnapshot();
    expect(validationSnapshotDataSchemaV3.parse({
      ...snapshot,
      pathname: '/private',
    })).toEqual(snapshot);
    expect(validationSnapshotDataSchemaV3.safeParse({
      ...snapshot,
      draft: { ...snapshot.draft, schemaVersion: 4 },
    }).success).toBe(false);
    expect(validationSnapshotDataSchemaV3.safeParse({
      ...snapshot,
      trustedCatalog: { ...snapshot.trustedCatalog, schemaVersion: 3 },
    }).success).toBe(false);
    expect(validationSnapshotDataSchemaV3.safeParse({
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
    expect(validationSnapshotDataSchemaV3.safeParse({ ...snapshot, draft }).success).toBe(false);
  });

  it('normalizes same-version validate and submit command envelopes', () => {
    const command = {
      schemaVersion: 1,
      data: { draftId: validationTestIds.draftId, expectedRevision: 7 },
    };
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

  it('bounds immutable report findings', () => {
    const snapshot = createValidStoredValidationSnapshot();
    const { snapshotHash } = encodeValidationSnapshotFixture(snapshot);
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
});
