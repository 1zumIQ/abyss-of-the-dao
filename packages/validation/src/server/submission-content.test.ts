import { describe, expect, it } from 'vitest';

import {
  MAX_SUBMISSION_REVIEW_QUEUE_SUMMARY_BYTES,
  projectAuthoringDraftToSubmissionContent,
  projectValidationSnapshotToSubmissionContent,
  submissionContentEnvelopeSchemaV3,
  submissionReviewQueueSummaryCodec,
} from '@daoyuan/domain/submission/content';
import {
  validationExecutionReportDataSchemaV1,
} from '@daoyuan/validation/domain';
import {
  WORKSHOP_DISPLAY_LABEL_MAX_LENGTH,
  WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from '@daoyuan/domain/mod-content';

import { activeWorkshopValidationRuleset } from '@daoyuan/rules/submission';
import {
  encodeSubmissionContent,
  encodeSubmissionReviewQueueSummary,
  encodeValidationSnapshot,
} from './canonical';
import { runValidationRuleset } from './runner';
import { encodeValidatedSnapshotSubmissionCandidate } from './submission-projection';
import {
  createStoredSubmissionContent,
  createStoredValidationSnapshot,
  createValidValidationDraft,
  createValidValidationSnapshot,
  privateAssetSource,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';

describe('validation snapshot submission normalization', () => {
  it('freezes blur metadata into the canonical Submission identity', () => {
    const draft = createValidValidationDraft();
    const source = privateAssetSource();
    const withAsset = {
      ...draft,
      assets: {
        [validationTestIds.assetId]: {
          label: 'Cover',
          path: 'assets/cover.webp',
          blobId: source.blobId,
          source: {
            kind: 'draft_private' as const,
            privateObjectId: validationTestIds.privateObjectId,
            blobId: source.blobId,
          },
        },
      },
    };
    const first = projectValidationSnapshotToSubmissionContent(
      createValidValidationSnapshot({
        draft: withAsset,
        assetSources: { [validationTestIds.assetId]: source },
      }),
    );
    const changedSource = privateAssetSource({
      blurDataURL: 'data:image/webp;base64,AAAB',
    });
    const second = projectValidationSnapshotToSubmissionContent(
      createValidValidationSnapshot({
        draft: withAsset,
        assetSources: { [validationTestIds.assetId]: changedSource },
      }),
    );

    expect(first.success).toBe(true);
    expect(second.success).toBe(true);
    if (!first.success || !second.success) return;
    expect(first.data.assets[validationTestIds.assetId]?.source.blurDataURL)
      .toBe(source.blurDataURL);
    expect(encodeSubmissionContent(createStoredSubmissionContent(first.data).content).contentHash)
      .not.toBe(encodeSubmissionContent(createStoredSubmissionContent(second.data).content).contentHash);
  });

  it('shares one strict projection with PackageRelease authoring snapshots', () => {
    const snapshot = createValidValidationSnapshot();

    expect(projectAuthoringDraftToSubmissionContent({
      packageId: snapshot.packageId,
      packageType: snapshot.packageType,
      baseReleaseId: snapshot.baseRelease?.releaseId ?? null,
      draft: snapshot.draft,
      assetSources: snapshot.assetSources,
    })).toEqual(projectValidationSnapshotToSubmissionContent(snapshot));

    expect(projectAuthoringDraftToSubmissionContent({
      packageId: snapshot.packageId,
      packageType: snapshot.packageType,
      baseReleaseId: snapshot.baseRelease?.releaseId ?? null,
      draft: snapshot.draft,
      assetSources: snapshot.assetSources,
      future: true,
    } as never)).toMatchObject({ success: false });
  });

  it('normalizes authoring numeric strings and recursion 0/1 without mutating the snapshot', () => {
    const draft = createValidValidationDraft();
    const entry = draft.entries[validationTestIds.entryId];
    if (entry?.type !== 'worldbook') throw new Error('Expected Worldbook fixture');
    const snapshot = createValidValidationSnapshot({
      draft: {
        ...draft,
        entries: {
          ...draft.entries,
          [validationTestIds.entryId]: {
            ...entry,
            content: {
              ...entry.content,
              worldbook: {
                ...entry.content.worldbook,
                insertion_order: '100',
                extensions: {
                  ...entry.content.worldbook.extensions,
                  position: '0',
                  probability: '100',
                  delay_until_recursion: 1,
                  scan_depth: '4',
                },
              },
            },
          },
        },
      },
    });
    const before = structuredClone(snapshot);

    const result = projectValidationSnapshotToSubmissionContent(snapshot);

    expect(result.success).toBe(true);
    if (!result.success) return;
    const normalized = result.data.entries[validationTestIds.entryId];
    if (normalized?.type !== 'worldbook') throw new Error('Expected normalized Worldbook');
    expect(normalized.content.worldbook.insertion_order).toBe(100);
    expect(normalized.content.worldbook.extensions.position).toBe(0);
    expect(normalized.content.worldbook.extensions.delay_until_recursion).toBe(true);
    expect(normalized.content.worldbook.extensions.scan_depth).toBe(4);
    expect(snapshot).toEqual(before);
  });

  it('returns all strict submission issues instead of failing at the first field', () => {
    const draft = createValidValidationDraft();
    const entry = draft.entries[validationTestIds.entryId];
    if (entry?.type !== 'worldbook') throw new Error('Expected Worldbook fixture');
    const snapshot = createValidValidationSnapshot({
      draft: {
        ...draft,
        displayName: '',
        summary: '',
        dependencies: {},
        entries: {
          ...draft.entries,
          [validationTestIds.entryId]: {
            ...entry,
            content: {
              ...entry.content,
              worldbook: {
                ...entry.content.worldbook,
                insertion_order: '01',
                position: '',
                extensions: {
                  ...entry.content.worldbook.extensions,
                  delay_until_recursion: 'not-a-number',
                },
              },
            },
          },
        },
      },
    });

    const result = projectValidationSnapshotToSubmissionContent(snapshot);

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.issues.length).toBeGreaterThanOrEqual(5);
    expect(result.issues.map(({ path }) => path.join('/'))).toEqual(expect.arrayContaining([
      'package/displayName',
      'summary',
      'dependencies',
      `entries/${validationTestIds.entryId}/content/worldbook/insertion_order`,
      `entries/${validationTestIds.entryId}/content/worldbook/extensions/delay_until_recursion`,
    ]));
  });

  it('strips same-version additions and rejects future submission versions', () => {
    const result = projectValidationSnapshotToSubmissionContent(
      createValidValidationSnapshot(),
    );
    if (!result.success) throw new Error('Expected valid projection');
    expect(submissionContentEnvelopeSchemaV3.parse({
      schemaVersion: 3,
      data: result.data,
      future: true,
    })).toEqual({ schemaVersion: 3, data: result.data });
    expect(submissionContentEnvelopeSchemaV3.safeParse({
      schemaVersion: 4,
      data: result.data,
    }).success).toBe(false);
  });

  it('keeps immutable submission display fields within every public consumer bound', () => {
    const draft = createValidValidationDraft();
    const source = privateAssetSource();
    draft.assets[validationTestIds.assetId] = {
      label: 'Cover',
      path: 'assets/cover.webp',
      blobId: source.blobId,
      source: {
        kind: 'draft_private',
        privateObjectId: validationTestIds.privateObjectId,
        blobId: source.blobId,
      },
    };
    const projected = projectValidationSnapshotToSubmissionContent(
      createValidValidationSnapshot({
        draft,
        assetSources: { [validationTestIds.assetId]: source },
      }),
    );
    if (!projected.success) throw new Error('Expected valid projection');
    const data = projected.data;

    expect(submissionContentEnvelopeSchemaV3.safeParse({
      schemaVersion: 3,
      data: {
        ...data,
        package: {
          ...data.package,
          displayName: 'x'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH + 1),
        },
      },
    }).success).toBe(false);
    expect(submissionContentEnvelopeSchemaV3.safeParse({
      schemaVersion: 3,
      data: {
        ...data,
        summary: 'x'.repeat(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH + 1),
      },
    }).success).toBe(false);
    expect(submissionContentEnvelopeSchemaV3.safeParse({
      schemaVersion: 3,
      data: {
        ...data,
        assets: {
          ...data.assets,
          [validationTestIds.assetId]: {
            ...data.assets[validationTestIds.assetId],
            label: 'x'.repeat(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH + 1),
          },
        },
      },
    }).success).toBe(false);
  });

  it('writes only the current bounded review queue summary envelope', () => {
    const projected = projectValidationSnapshotToSubmissionContent(
      createValidValidationSnapshot(),
    );
    if (!projected.success) throw new Error('Expected valid projection');

    const encoded = encodeSubmissionReviewQueueSummary(createStoredSubmissionContent(projected.data).content);
    expect(encoded.payloadBytes).toBeLessThanOrEqual(
      MAX_SUBMISSION_REVIEW_QUEUE_SUMMARY_BYTES,
    );
    expect(encoded.envelope).toEqual({
      schemaVersion: 1,
      data: {
        packageId: projected.data.package.id,
        packageType: projected.data.package.type,
        version: projected.data.package.version,
        displayName: projected.data.package.displayName,
      },
    });
    expect(submissionReviewQueueSummaryCodec.decode({
      ...encoded.envelope,
      additiveRoot: true,
      data: {
        ...encoded.envelope.data,
        additiveData: true,
      },
    })).toEqual(encoded.envelope);
    expect(() => submissionReviewQueueSummaryCodec.decode({
      schemaVersion: 2,
      data: encoded.envelope.data,
    })).toThrow();
    expect(() => submissionReviewQueueSummaryCodec.decode({
      schemaVersion: 1,
      data: {
        ...encoded.envelope.data,
        packageId: `dlc:daoyuan.${'a'.repeat(117)}`,
        packageType: 'dlc',
      },
    })).toThrow();
  });

  it('projects and canonically encodes a passing run exactly once', async () => {
    const { snapshot, store } = createStoredValidationSnapshot();
    const snapshotHash = encodeValidationSnapshot(snapshot).snapshotHash;
    const report = await runValidationRuleset({
      validationRunId: validationTestIds.validationRunId,
      snapshotId: validationTestIds.snapshotId,
      snapshot,
      snapshotHash,
      registry: activeWorkshopValidationRuleset,
      entryContent: store.resolver,
    });
    const input = {
      validationRunId: validationTestIds.validationRunId,
      snapshotId: validationTestIds.snapshotId,
      snapshotHash,
      rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
      snapshot,
      report,
    };

    const first = encodeValidatedSnapshotSubmissionCandidate(input);
    const second = encodeValidatedSnapshotSubmissionCandidate(input);

    expect(first).toEqual(second);
    expect(first).toMatchObject({
      success: true,
      contentHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
      assetIds: [],
    });
    if (!first.success) return;
    expect(first.payloadBytes).toBe(new TextEncoder().encode(first.canonicalJson).byteLength);
    expect(Object.isFrozen(first.envelope.data.entries)).toBe(true);
  });

  it('never creates a candidate for blocked, failed, or mismatched runs', async () => {
    const { snapshot, store } = createStoredValidationSnapshot();
    const snapshotHash = encodeValidationSnapshot(snapshot).snapshotHash;
    const passed = await runValidationRuleset({
      validationRunId: validationTestIds.validationRunId,
      snapshotId: validationTestIds.snapshotId,
      snapshot,
      snapshotHash,
      registry: activeWorkshopValidationRuleset,
      entryContent: store.resolver,
    });
    if (passed.status !== 'completed') throw new Error('Expected completed report');
    const finding = {
      source: 'validation' as const,
      ruleId: 'test.blocking',
      ruleVersion: '1',
      code: 'blocked',
      severity: 'error' as const,
      message: 'Blocked',
      locator: {
        area: 'package' as const,
        target: { kind: 'package' as const },
      },
      relatedLocators: [],
    };
    const blocked = validationExecutionReportDataSchemaV1.parse({
      ...passed,
      findings: [finding],
      summary: {
        errorCount: 1,
        warningCount: 0,
        infoCount: 0,
        gate: 'blocked',
      },
    });
    const failed = validationExecutionReportDataSchemaV1.parse({
      validationRunId: passed.validationRunId,
      snapshotId: passed.snapshotId,
      draftId: passed.draftId,
      revision: passed.revision,
      sourceDraftHash: passed.sourceDraftHash,
      snapshotHash: passed.snapshotHash,
      catalogHash: passed.catalogHash,
      rulesetVersion: passed.rulesetVersion,
      status: 'failed',
      failure: {
        code: 'rule_execution_failed',
        message: 'A validation rule could not complete',
        retryable: false,
      },
    });
    const base = {
      validationRunId: validationTestIds.validationRunId,
      snapshotId: validationTestIds.snapshotId,
      snapshotHash,
      rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
      snapshot,
    };

    expect(encodeValidatedSnapshotSubmissionCandidate({
      ...base,
      report: blocked,
    })).toMatchObject({ success: false, reason: 'validation_not_passed' });
    expect(encodeValidatedSnapshotSubmissionCandidate({
      ...base,
      report: failed,
    })).toMatchObject({ success: false, reason: 'validation_not_passed' });
    expect(encodeValidatedSnapshotSubmissionCandidate({
      ...base,
      report: { ...passed, snapshotHash: '0'.repeat(64) },
    })).toMatchObject({ success: false, reason: 'validation_identity_mismatch' });
  });
});
