import { describe, expect, it } from '@jest/globals';

import {
  WORKSHOP_REVIEW_README_PREVIEW_MAX_BYTES,
  WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES,
  reviewClaimTransportResponseSchemaV1,
  reviewQueueTransportResponseSchemaV1,
  reviewSubmissionSectionTransportSchemaV1,
} from './transport';
import type { WorkshopActor } from '@/modules/identity/domain';
import type {
  ReviewClaimReadModelV1,
  ReviewDecisionReadModelV1,
  ReviewQueueReadModelV1,
} from './contracts';
import {
  projectReviewClaimTransport,
  projectReviewDecisionTransport,
  projectReviewQueueTransport,
} from '@/modules/review/server';

const ids = Object.freeze({
  viewer: '01890d57-02d8-7cc1-98a1-123456789a01',
  otherViewer: '01890d57-02d8-7cc1-98a1-123456789a02',
  submission: '01890d57-02d8-7cc1-98a1-123456789a03',
  packageRecord: '01890d57-02d8-7cc1-98a1-123456789a04',
  workItem: '01890d57-02d8-7cc1-98a1-123456789a05',
  snapshot: '01890d57-02d8-7cc1-98a1-123456789a06',
  validationRun: '01890d57-02d8-7cc1-98a1-123456789a07',
  claim: '01890d57-02d8-7cc1-98a1-123456789a08',
  decision: '01890d57-02d8-7cc1-98a1-123456789a09',
  publication: '01890d57-02d8-7cc1-98a1-123456789a0a',
});
const hash = 'a'.repeat(64);
const publisherId = `pub_v1_${'b'.repeat(32)}`;
function viewer(roles: WorkshopActor['roles'] = ['moderator']): WorkshopActor {
  return {
    profileId: ids.viewer,
    publisherId,
    status: 'active',
    roles,
  };
}
const lineage = Object.freeze({
  submissionId: ids.submission,
  packageRecordId: ids.packageRecord,
  workItemId: ids.workItem,
  snapshotId: ids.snapshot,
  snapshotHash: hash,
  validationRunId: ids.validationRun,
  rulesetVersion: 'workshop-v1',
  rulesetManifestHash: hash,
  reportHash: hash,
  contentHash: hash,
  packageId: `mod:${publisherId}.snow`,
  version: '1.0.0',
});
const internalClaim: ReviewClaimReadModelV1 = Object.freeze({
  claimId: ids.claim,
  claimedByProfileId: ids.viewer,
  claimGeneration: 2,
  claimedAt: '2026-07-19T00:00:00.000Z',
  expiresAt: '2026-07-19T00:10:00.000Z',
});

function internalQueue(): ReviewQueueReadModelV1 {
  return {
    items: [{
      ...lineage,
      packageType: 'mod',
      displayName: 'Snow',
      ownerProfileId: ids.otherViewer,
      submittedAt: '2026-07-19T00:00:00.000Z',
      advisoryClaim: internalClaim,
    }],
    nextCursor: null,
  };
}

describe('Workshop review browser transport', () => {
  it.each([
    ['entry', {
      kind: 'entry',
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a0b',
      type: 'worldbook',
    }, WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES],
    ['README', { kind: 'readme' }, WORKSHOP_REVIEW_README_PREVIEW_MAX_BYTES],
    ['style', { kind: 'style', path: 'assets/theme.css' }, WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES],
  ] as const)('enforces the %s preview limit in UTF-8 bytes', (_label, identity, maxBytes) => {
    const valid = '界'.repeat(Math.floor(maxBytes / 3));
    const oversized = `${valid}界`;

    expect(reviewSubmissionSectionTransportSchemaV1.safeParse({
      ...identity,
      preview: valid,
      sourceByteLength: Buffer.byteLength(valid, 'utf8'),
      truncated: false,
    }).success).toBe(true);
    expect(oversized.length).toBeLessThan(maxBytes);
    expect(reviewSubmissionSectionTransportSchemaV1.safeParse({
      ...identity,
      preview: oversized,
      sourceByteLength: Buffer.byteLength(oversized, 'utf8'),
      truncated: false,
    }).success).toBe(false);
  });

  it('binds preview truncation metadata to the exact UTF-8 lengths', () => {
    const preview = '界';
    const entry = {
      kind: 'entry' as const,
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a0b',
      type: 'worldbook' as const,
      preview,
    };

    expect(reviewSubmissionSectionTransportSchemaV1.safeParse({
      ...entry,
      sourceByteLength: 4,
      truncated: false,
    }).success).toBe(false);
    expect(reviewSubmissionSectionTransportSchemaV1.safeParse({
      ...entry,
      sourceByteLength: 2,
      truncated: true,
    }).success).toBe(false);
    expect(reviewSubmissionSectionTransportSchemaV1.safeParse({
      kind: 'readme',
      preview: null,
      sourceByteLength: 1,
      truncated: true,
    }).success).toBe(false);
  });

  it('projects owner and claim state without any profile identifier', () => {
    const queue = projectReviewQueueTransport(internalQueue(), viewer());
    const serialized = JSON.stringify(reviewQueueTransportResponseSchemaV1.parse({
      schemaVersion: 1,
      data: queue,
    }));

    expect(queue.items[0]).toMatchObject({
      owner: { kind: 'community', publisherId },
      advisoryClaim: {
        claimed: true,
        ownedByViewer: true,
        releaseToken: { claimId: ids.claim, claimGeneration: 2 },
      },
    });
    expect(queue.allowedPackageTypes).toEqual(['mod']);
    expect(serialized).not.toContain('profileId');
    expect(serialized).not.toContain(ids.viewer);
    expect(serialized).not.toContain(ids.otherViewer);
  });

  it('projects queue filters from the current reviewer capabilities', () => {
    expect(projectReviewQueueTransport(internalQueue(), viewer(['moderator'])))
      .toMatchObject({ allowedPackageTypes: ['mod'] });
    expect(projectReviewQueueTransport(internalQueue(), viewer(['admin'])))
      .toMatchObject({ allowedPackageTypes: ['mod', 'dlc'] });
  });

  it('returns the fenced release token only to its current owner', () => {
    expect(projectReviewClaimTransport(internalClaim, ids.otherViewer)).toEqual({
      claimed: true,
      expiresAt: internalClaim.expiresAt,
      ownedByViewer: false,
      releaseToken: null,
    });
    expect(projectReviewClaimTransport(null, ids.viewer)).toEqual({
      claimed: false,
      expiresAt: null,
      ownedByViewer: false,
      releaseToken: null,
    });
  });

  it('projects a safe reviewer label while keeping the internal audit identity private', () => {
    const internal: ReviewDecisionReadModelV1 = {
      decisionId: ids.decision,
      ...lineage,
      reviewerProfileId: ids.viewer,
      reviewerEffectiveRole: 'moderator',
      detailsHash: hash,
      decidedAt: '2026-07-19T00:10:00.000Z',
      outcome: 'approved',
      note: null,
      releasePublication: {
        releasePublicationId: ids.publication,
        status: 'pending',
      },
    };
    const projected = projectReviewDecisionTransport(internal);

    expect(projected.reviewer).toEqual({ role: 'moderator', label: '审核员' });
    expect(JSON.stringify(projected)).not.toContain('profileId');
    expect(JSON.stringify(projected)).not.toContain(ids.viewer);
  });

  it('fails closed on forged ownership and strips additive identity fields', () => {
    expect(reviewClaimTransportResponseSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        submissionId: ids.submission,
        advisoryClaim: {
          claimed: true,
          expiresAt: internalClaim.expiresAt,
          ownedByViewer: false,
          releaseToken: {
            claimId: ids.claim,
            claimGeneration: 2,
          },
        },
      },
    }).success).toBe(false);
    expect(reviewQueueTransportResponseSchemaV1.parse({
      schemaVersion: 1,
      additiveEnvelopeField: true,
      data: {
        ...projectReviewQueueTransport(internalQueue(), viewer()),
        additiveDataField: true,
        items: [{
          ...projectReviewQueueTransport(internalQueue(), viewer()).items[0],
          ownerProfileId: ids.otherViewer,
        }],
      },
    })).toEqual({
      schemaVersion: 1,
      data: projectReviewQueueTransport(internalQueue(), viewer()),
    });
    expect(reviewQueueTransportResponseSchemaV1.safeParse({
      schemaVersion: 2,
      data: projectReviewQueueTransport(internalQueue(), viewer()),
    }).success).toBe(false);
  });

});
