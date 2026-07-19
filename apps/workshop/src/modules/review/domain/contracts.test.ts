import { describe, expect, it } from '@jest/globals';

import {
  acquireReviewClaimCommandSchemaV1,
  approveSubmissionCommandSchemaV1,
  getReviewAssetPreviewCommandSchemaV1,
  getReviewSubmissionCommandSchemaV1,
  listReviewQueueQuerySchemaV1,
  rejectSubmissionCommandSchemaV1,
  releasePublicationInputCodec,
  releasePublicationStatusSchema,
  reviewClaimAuditCodec,
  reviewDecisionDetailsCodec,
  reviewFeedbackCodec,
  reviewQueueItemSchemaV1,
} from './contracts';

const ids = {
  submissionId: '01890d57-02d8-7cc1-98a1-123456789a01',
  packageRecordId: '01890d57-02d8-7cc1-98a1-123456789a02',
  workItemId: '01890d57-02d8-7cc1-98a1-123456789a03',
  snapshotId: '01890d57-02d8-7cc1-98a1-123456789a04',
  validationRunId: '01890d57-02d8-7cc1-98a1-123456789a05',
  decisionId: '01890d57-02d8-7cc1-98a1-123456789a06',
  publicationId: '01890d57-02d8-7cc1-98a1-123456789a07',
  feedbackId: '01890d57-02d8-7cc1-98a1-123456789a08',
  claimId: '01890d57-02d8-7cc1-98a1-123456789a09',
  profileId: '01890d57-02d8-7cc1-98a1-123456789a0a',
};

const hash = 'a'.repeat(64);
const modPackageId = `mod:pub_v1_${'b'.repeat(32)}.snow`;

const feedback = {
  source: 'review' as const,
  feedbackId: ids.feedbackId,
  code: 'review_issue',
  message: 'Clarify this field.',
  locator: {
    area: 'package' as const,
    target: { kind: 'package' as const },
    pointer: '/summary',
  },
  relatedLocators: [],
};

const lineage = {
  submissionId: ids.submissionId,
  packageRecordId: ids.packageRecordId,
  workItemId: ids.workItemId,
  snapshotId: ids.snapshotId,
  snapshotHash: hash,
  validationRunId: ids.validationRunId,
  rulesetVersion: 'workshop-v1',
  rulesetManifestHash: hash,
  reportHash: hash,
  contentHash: hash,
  packageId: modPackageId,
  version: '1.0.0',
};

describe('Workshop review V1 contracts', () => {
  it('normalizes same-version commands and rejects future versions', () => {
    expect(approveSubmissionCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        submissionId: ids.submissionId,
        expectedSnapshotHash: hash,
        note: null,
      },
    }).success).toBe(true);
    expect(rejectSubmissionCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        submissionId: ids.submissionId,
        expectedSnapshotHash: hash,
        reason: 'Needs revision.',
        feedback: [{
          message: feedback.message,
          locator: feedback.locator,
          relatedLocators: [],
        }],
      },
    }).success).toBe(true);
    expect(listReviewQueueQuerySchemaV1.parse({
      schemaVersion: 1,
      extension: true,
      data: { extension: true },
    }).data).toEqual({ packageType: 'all', cursor: null, limit: 30 });
    expect(acquireReviewClaimCommandSchemaV1.safeParse({
      schemaVersion: 2,
      data: {
        submissionId: ids.submissionId,
        expectedSnapshotHash: hash,
      },
    }).success).toBe(false);
    expect(getReviewSubmissionCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { submissionId: ids.submissionId },
    }).success).toBe(true);
    expect(getReviewAssetPreviewCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        submissionId: ids.submissionId,
        assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789a0b',
      },
    }).success).toBe(true);
    expect(getReviewSubmissionCommandSchemaV1.safeParse({
      schemaVersion: 2,
      data: { submissionId: ids.submissionId },
    }).success).toBe(false);
    expect(approveSubmissionCommandSchemaV1.parse({
      schemaVersion: 1,
      envelopeExtension: true,
      data: {
        submissionId: ids.submissionId,
        expectedSnapshotHash: hash,
        note: null,
        future: true,
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        submissionId: ids.submissionId,
        expectedSnapshotHash: hash,
        note: null,
      },
    });
  });

  it('round-trips discriminated decisions and fails closed on future envelopes', () => {
    const approved = reviewDecisionDetailsCodec.encode({ outcome: 'approved', note: null });
    const rejected = reviewDecisionDetailsCodec.encode({
      outcome: 'rejected',
      reason: 'Needs revision.',
      feedback: [feedback],
    });

    expect(reviewDecisionDetailsCodec.decode(approved).data.outcome).toBe('approved');
    expect(reviewDecisionDetailsCodec.decode(rejected).data).toMatchObject({
      outcome: 'rejected',
      feedback: [{ source: 'review' }],
    });
    expect(reviewDecisionDetailsCodec.safeDecode({
      schemaVersion: 2,
      data: approved.data,
    }).success).toBe(false);
    expect(reviewDecisionDetailsCodec.decode({
      schemaVersion: 1,
      extension: true,
      data: { outcome: 'approved', reason: 'wrong branch', note: null },
    })).toEqual(approved);
  });

  it('uses the shared review feedback contract and rejects duplicate feedback IDs', () => {
    expect(reviewFeedbackCodec.decode(reviewFeedbackCodec.encode(feedback)).data).toEqual(feedback);
    expect(reviewFeedbackCodec.decode({
      schemaVersion: 1,
      extension: true,
      data: { ...feedback, extension: true },
    })).toEqual(reviewFeedbackCodec.encode(feedback));
    expect(reviewDecisionDetailsCodec.safeDecode({
      schemaVersion: 1,
      data: {
        outcome: 'rejected',
        reason: 'Needs revision.',
        feedback: [feedback, feedback],
      },
    }).success).toBe(false);
  });

  it('freezes the complete release publication lineage in a migratable envelope', () => {
    const encoded = releasePublicationInputCodec.encode({
      releasePublicationId: ids.publicationId,
      approvalDecisionId: ids.decisionId,
      ...lineage,
    });

    expect(releasePublicationInputCodec.decode(encoded)).toEqual(encoded);
    expect(releasePublicationInputCodec.decode({
      ...encoded,
      extension: true,
      data: { ...encoded.data, extension: true },
    })).toEqual(encoded);
    expect(releasePublicationInputCodec.safeDecode({
      schemaVersion: 2,
      data: encoded.data,
    }).success).toBe(false);
  });

  it('exports the complete release publication lifecycle as one strict status schema', () => {
    expect(releasePublicationStatusSchema.options).toEqual([
      'pending',
      'running',
      'failed',
      'succeeded',
    ]);
    expect(releasePublicationStatusSchema.safeParse('cancelled').success).toBe(false);
  });

  it('allows ownerless DLC queue items and keeps claim state advisory', () => {
    const queueItem = reviewQueueItemSchemaV1.parse({
      ...lineage,
      packageId: 'dlc:daoyuan.snow',
      packageType: 'dlc',
      displayName: 'Snow',
      ownerProfileId: null,
      submittedAt: '2026-07-19T00:00:00.000Z',
      advisoryClaim: {
        claimId: ids.claimId,
        claimedByProfileId: ids.profileId,
        claimGeneration: 1,
        claimedAt: '2026-07-19T00:00:00.000Z',
        expiresAt: '2026-07-19T00:10:00.000Z',
      },
    });

    expect(queueItem.ownerProfileId).toBeNull();
    expect(queueItem.advisoryClaim?.claimGeneration).toBe(1);
    expect(reviewQueueItemSchemaV1.safeParse({
      ...queueItem,
      packageType: 'mod',
      packageId: modPackageId,
    }).success).toBe(false);
    expect(reviewQueueItemSchemaV1.safeParse({
      ...queueItem,
      ownerProfileId: ids.profileId,
    }).success).toBe(false);
    expect(reviewQueueItemSchemaV1.safeParse({
      ...queueItem,
      advisoryClaim: {
        ...queueItem.advisoryClaim,
        expiresAt: '2026-07-18T23:59:00.000Z',
      },
    }).success).toBe(false);
  });

  it('persists every advisory claim audit action through one migratable codec', () => {
    for (const [index, action] of (
      ['acquire', 'renew', 'takeover', 'release'] as const
    ).entries()) {
      const encoded = reviewClaimAuditCodec.encode({
        action,
        submissionId: ids.submissionId,
        claimId: ids.claimId,
        generation: index + 1,
        reviewerProfileId: ids.profileId,
      });
      expect(reviewClaimAuditCodec.decode(encoded)).toEqual(encoded);
    }
    expect(reviewClaimAuditCodec.safeDecode({
      schemaVersion: 2,
      data: {
        action: 'acquire',
        submissionId: ids.submissionId,
        claimId: ids.claimId,
        generation: 1,
        reviewerProfileId: ids.profileId,
      },
    }).success).toBe(false);
    expect(reviewClaimAuditCodec.decode({
      schemaVersion: 1,
      extension: true,
      data: {
        action: 'acquire',
        submissionId: ids.submissionId,
        claimId: ids.claimId,
        generation: 1,
        reviewerProfileId: ids.profileId,
        future: true,
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        action: 'acquire',
        submissionId: ids.submissionId,
        claimId: ids.claimId,
        generation: 1,
        reviewerProfileId: ids.profileId,
      },
    });
  });
});
