import { describe, expect, it } from 'vitest';

import { createReviewDiff } from '@daoyuan/domain/content-diff/computation';
import { materializedAuthoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';
import {
  projectValidationSnapshotToSubmissionContent,
  submissionContentCodec,
  storedSubmissionContentDataSchema,
  type StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';
import { createStoredSubmissionContent } from '@daoyuan/domain/submission/testing/validation-fixtures';
import { reviewSubmissionDetailReadModelSchemaV2 } from '@daoyuan/review/domain';

import {
  createReviewTestDraft,
  createReviewTestSnapshot,
  reviewPrivateAssetSource,
  reviewTestIds,
} from './__fixtures__/review';

/** The stored form of test content: Regex/script bodies move to test resources. */
const storedReviewContent = (content: Parameters<typeof createStoredSubmissionContent>[0]) => createStoredSubmissionContent(content).content;

const secondEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac1';

/** Two Worldbook entries, one asset, a README and a stylesheet, as submitted. */
function reviewContent(): StoredSubmissionContentData {
  const base = createReviewTestDraft();
  const firstEntry = base.entries[reviewTestIds.entryId];
  if (firstEntry?.type !== 'worldbook' || firstEntry.operation !== 'add') throw new TypeError('Expected Worldbook fixture');
  const assetBlobId = `sha256:${'d'.repeat(64)}`;
  const draft = materializedAuthoringDraftDataSchema.parse({
    ...base,
    readme: '# Snow\n\nOld line.\n',
    styles: { 'assets/theme.css': '.snow { color: white; }\n' },
    assets: {
      [reviewTestIds.assetId]: {
        label: 'Snow',
        path: 'assets/snow.webp',
        blobId: assetBlobId,
        source: {
          kind: 'draft_private',
          privateObjectId: reviewTestIds.privateObjectId,
          blobId: assetBlobId,
        },
      },
    },
    entries: {
      ...base.entries,
      [secondEntryId]: {
        type: 'worldbook',
        operation: 'add',
        content: {
          ...firstEntry.content,
          displayName: 'Second',
          worldbook: { ...firstEntry.content.worldbook, id: 1, comment: 'Second', content: 'Second entry.' },
        },
      },
    },
    ordering: {
      ...base.ordering,
      worldbookOrder: [reviewTestIds.entryId, secondEntryId],
      styleOrder: ['assets/theme.css'],
    },
  });
  const projection = projectValidationSnapshotToSubmissionContent(createReviewTestSnapshot({
    draft,
    assetSources: { [reviewTestIds.assetId]: reviewPrivateAssetSource() },
  }));
  if (!projection.success) throw new TypeError('Expected valid submission projection');
  // Worldbook-only content is identical in its stored form.
  return storedSubmissionContentDataSchema.parse(projection.data);
}

describe('Workshop review detail read model', () => {
  it('accepts an ownerless DLC in the shared queue detail model', () => {
    const source = reviewContent();
    const content = storedSubmissionContentDataSchema.parse({
      ...source,
      package: {
        type: 'dlc',
        id: 'dlc:daoyuan.snow',
        name: 'daoyuan.snow',
        version: '1.0.0',
        displayName: 'Snow',
      },
    });
    const lineage = {
      submissionId: '01890d57-02d8-7cc1-98a1-123456789a01',
      packageRecordId: reviewTestIds.packageRecordId,
      workItemId: reviewTestIds.workItemId,
      snapshotId: reviewTestIds.snapshotId,
      snapshotHash: 'a'.repeat(64),
      validationRunId: reviewTestIds.validationRunId,
      rulesetVersion: 'workshop-v1',
      reportHash: 'c'.repeat(64),
      contentHash: 'd'.repeat(64),
      packageId: content.package.id,
      version: content.package.version,
    };
    const validationReport = {
      schemaVersion: 1 as const,
      data: {
        validationRunId: lineage.validationRunId,
        snapshotId: lineage.snapshotId,
        draftId: reviewTestIds.draftId,
        revision: 7,
        sourceDraftHash: 'e'.repeat(64),
        snapshotHash: lineage.snapshotHash,
        catalogHash: 'f'.repeat(64),
        rulesetVersion: lineage.rulesetVersion,
        status: 'completed' as const,
        findings: [],
        summary: { errorCount: 0, warningCount: 0, infoCount: 0, gate: 'passed' as const },
      },
    };

    const detail = reviewSubmissionDetailReadModelSchemaV2.parse({
      submission: {
        ...lineage,
        packageType: 'dlc',
        displayName: 'Snow',
        ownerProfileId: null,
        submittedAt: '2026-07-19T00:00:00.000Z',
      },
      content: submissionContentCodec.encode(storedReviewContent(content)),
      validationReport,
      decision: null,
      diff: createReviewDiff({ baseline: null, current: content }),
      resolutionEvidence: {
        resolvable: true,
        compatibleCoreVersions: ['5.2.0'],
        attempts: [{
          coreVersion: '5.2.0',
          status: 'resolved',
          loadOrder: [
            { kind: 'core', id: 'daoyuan.core' },
            { kind: 'package', id: content.package.id },
          ],
          dependencyDeclarations: [{
            declaredById: content.package.id,
            targetId: 'daoyuan.core',
            range: '^5.2.0',
          }],
          dependencyPath: [{
            declaredById: content.package.id,
            targetId: 'daoyuan.core',
            range: '^5.2.0',
          }],
        }],
      },
      validationEvidence: { isStale: false, staleReasons: [] },
    });

    expect(detail.submission.ownerProfileId).toBeNull();
  });
});
