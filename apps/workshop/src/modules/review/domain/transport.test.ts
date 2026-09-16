import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_REVIEW_README_PREVIEW_MAX_BYTES,
  WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES,
  reviewQueueTransportResponseSchemaV1,
  reviewSubmissionSectionTransportSchemaV1,
} from './transport';
import type { WorkshopActor } from '@/modules/identity/domain';
import type {
  ReviewDecisionReadModelV1,
  ReviewQueueReadModelV1,
} from './contracts';
import {
  projectReviewDecisionTransport,
  projectReviewQueueTransport,
} from '@/modules/review/server/transport';

const ids = Object.freeze({
  viewer: '01890d57-02d8-7cc1-98a1-123456789a01',
  otherViewer: '01890d57-02d8-7cc1-98a1-123456789a02',
  submission: '01890d57-02d8-7cc1-98a1-123456789a03',
  packageRecord: '01890d57-02d8-7cc1-98a1-123456789a04',
  workItem: '01890d57-02d8-7cc1-98a1-123456789a05',
  snapshot: '01890d57-02d8-7cc1-98a1-123456789a06',
  validationRun: '01890d57-02d8-7cc1-98a1-123456789a07',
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
  reportHash: hash,
  contentHash: hash,
  packageId: `mod:${publisherId}.snow`,
  version: '1.0.0',
});
function internalQueue(): ReviewQueueReadModelV1 {
  return {
    items: [{
      ...lineage,
      packageType: 'mod',
      displayName: 'Snow',
      ownerProfileId: ids.otherViewer,
      submittedAt: '2026-07-19T00:00:00.000Z',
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

  it('projects owner visibility without any profile identifier', () => {
    const queue = projectReviewQueueTransport(internalQueue(), viewer());
    const serialized = JSON.stringify(reviewQueueTransportResponseSchemaV1.parse({
      schemaVersion: 1,
      data: queue,
    }));

    expect(queue.items[0]).toMatchObject({
      owner: { kind: 'community', publisherId },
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

  it('strips additive identity fields from queue transport', () => {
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

  it('parses entry summary with recursion fields and provides backward-compatible defaults', () => {
    const legacy = {
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a0b',
      type: 'worldbook',
      label: '青丘狐族',
      position: 1,
    };
    const parsedLegacy = reviewSubmissionSectionTransportSchemaV1.parse({
      kind: 'entries',
      items: [legacy],
      total: 1,
      nextOffset: null,
    });
    if (parsedLegacy.kind !== 'entries') throw new Error('Expected entries');
    expect(parsedLegacy.items[0]).toEqual({
      ...legacy,
      enabled: true,
      excludeRecursion: null,
      preventRecursion: null,
      recursionWarning: false,
    });

    const explicit = {
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a0c',
      type: 'worldbook',
      label: '递归条目',
      position: 2,
      enabled: true,
      excludeRecursion: false,
      preventRecursion: true,
      recursionWarning: true,
    };
    const parsedExplicit = reviewSubmissionSectionTransportSchemaV1.parse({
      kind: 'entries',
      items: [explicit],
      total: 1,
      nextOffset: null,
    });
    if (parsedExplicit.kind !== 'entries') throw new Error('Expected entries');
    expect(parsedExplicit.items[0]).toEqual(explicit);
  });
});
