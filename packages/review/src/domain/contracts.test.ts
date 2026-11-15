import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  getReviewAssetPreviewCommandSchemaV1,
  getReviewSubmissionCommandSchemaV1,
  listReviewQueueQuerySchemaV1,
  reviewDecisionActionSchemaV1,
  reviewDecisionDetailsCodec,
  reviewFeedbackCodec,
  reviewQueueItemSchemaV1,
} from './contracts';
import { releasePublicationStatusSchema } from '@daoyuan/publication/domain/release-publication';

const ids = {
  submissionId: '01890d57-02d8-7cc1-98a1-123456789a01',
  packageRecordId: '01890d57-02d8-7cc1-98a1-123456789a02',
  workItemId: '01890d57-02d8-7cc1-98a1-123456789a03',
  snapshotId: '01890d57-02d8-7cc1-98a1-123456789a04',
  validationRunId: '01890d57-02d8-7cc1-98a1-123456789a05',
  decisionId: '01890d57-02d8-7cc1-98a1-123456789a06',
  publicationId: '01890d57-02d8-7cc1-98a1-123456789a07',
  feedbackId: '01890d57-02d8-7cc1-98a1-123456789a08',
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
  reportHash: hash,
  contentHash: hash,
  packageId: modPackageId,
  version: '1.0.0',
};

describe('Workshop review V1 contracts', () => {
  it('normalizes same-version commands and rejects future versions', () => {
    expect(reviewDecisionActionSchemaV1.parse({ action: 'approve' })).toEqual({
      action: 'approve',
      note: null,
    });
    expect(reviewDecisionActionSchemaV1.parse({
      action: 'reject',
      reason: 'Needs revision.',
    })).toEqual({
      action: 'reject',
      reason: 'Needs revision.',
      feedback: [],
    });
    expect(listReviewQueueQuerySchemaV1.parse({
      schemaVersion: 1,
      extension: true,
      data: { extension: true },
    }).data).toEqual({ packageType: 'all', lane: 'all', cursor: null, limit: 30 });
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
    expect(reviewDecisionActionSchemaV1.safeParse({
      action: 'approve',
      reason: 'wrong branch',
    }).success).toBe(true);
    expect(reviewDecisionActionSchemaV1.safeParse({
      action: 'unknown',
    }).success).toBe(false);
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

  it('exports the complete release publication lifecycle as one strict status schema', () => {
    expect(releasePublicationStatusSchema.options).toEqual([
      'pending',
      'running',
      'failed',
      'succeeded',
    ]);
    expect(releasePublicationStatusSchema.safeParse('cancelled').success).toBe(false);
  });

  it('allows ownerless DLC queue items and binds ownership to package type', () => {
    const queueItem = reviewQueueItemSchemaV1.parse({
      ...lineage,
      packageId: 'dlc:daoyuan.snow',
      packageType: 'dlc',
      displayName: 'Snow',
      ownerProfileId: null,
      submittedAt: '2026-07-19T00:00:00.000Z',
    });

    expect(queueItem.ownerProfileId).toBeNull();
    expect(reviewQueueItemSchemaV1.safeParse({
      ...queueItem,
      packageType: 'mod',
      packageId: modPackageId,
    }).success).toBe(false);
    expect(reviewQueueItemSchemaV1.safeParse({
      ...queueItem,
      ownerProfileId: ids.profileId,
    }).success).toBe(false);
  });
});

/**
 * Frozen bytes of the release-revision v1 writer. Both persistence envelopes
 * are single-version lineages whose persisted branch has kept the same shape
 * since the shipped baseline, so one fixture per codec pins those bytes.
 */
const frozenReviewFeedbackPayloadV1 = `{"source":"review","feedbackId":"${ids.feedbackId}","code":"review_issue","message":"Clarify this field.","locator":{"area":"package","target":{"kind":"package"},"pointer":"/summary"},"relatedLocators":[]}`;
const frozenReviewFeedbackV1 = `{"schemaVersion":1,"data":${frozenReviewFeedbackPayloadV1}}`;
const frozenReviewDecisionDetailsV1 = `{"schemaVersion":1,"data":{"outcome":"rejected","reason":"Needs revision.","feedback":[${frozenReviewFeedbackPayloadV1}]}}`;

describe('frozen review persistence envelopes', () => {
  it('reads frozen v1 review feedback bytes without reinterpretation', () => {
    const decoded = decodeFrozenBytes(reviewFeedbackCodec, frozenReviewFeedbackV1);

    expect(decoded.schemaVersion).toBe(1);
    expect(decoded.data).toEqual(feedback);
  });

  it('reads frozen v1 review decision details bytes without reinterpretation', () => {
    const decoded = decodeFrozenBytes(reviewDecisionDetailsCodec, frozenReviewDecisionDetailsV1);

    expect(decoded.schemaVersion).toBe(1);
    expect(decoded.data).toEqual({
      outcome: 'rejected',
      reason: 'Needs revision.',
      feedback: [feedback],
    });
  });

  it('fails closed on a future review feedback envelope version', () => {
    expect(reviewFeedbackCodec.safeDecode({
      ...decodeFrozenBytes(reviewFeedbackCodec, frozenReviewFeedbackV1),
      schemaVersion: 2,
    }).success).toBe(false);
  });
});
