import { describe, expect, it } from 'vitest';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { MAX_README_PREVIEW_BYTES } from '@daoyuan/registry/domain/contracts';

import {
  WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES,
  reviewQueueTransportResponseSchemaV1,
  reviewDecisionRequestCommandSchemaV1,
  reviewDecisionTransportCodec,
  reviewDecisionTransportCommandSchemaV1,
  reviewSubmissionDetailTransportSchemaV4,
  reviewSubmissionSectionTransportCodec,
  reviewSubmissionSectionTransportSchemaV3,
  reviewDiffDataTransportCodec,
  reviewSubmissionEntryRawTransportCodec,
} from './transport';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type {
  ReviewDecisionReadModelV1,
  ReviewQueueReadModelV1,
} from './contracts';
import {
  projectReviewDecisionTransport,
  projectReviewQueueTransport,
} from '@daoyuan/review/server/transport';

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
const otherPublisherId = `pub_v1_${'c'.repeat(32)}`;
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
    lanes: { waiting: 1, overdue: 1, stale: 0, scripts: 1 },
    items: [{
      submission: {
        ...lineage,
        packageType: 'mod',
        displayName: 'Snow',
        ownerProfileId: ids.otherViewer,
        submittedAt: '2026-07-19T00:00:00.000Z',
      },
      publisher: { publisherId, displayName: 'Snow Studio', username: 'snowstudio' },
      baseVersion: '0.9.0',
      checks: { warningCount: 2, infoCount: 0, staleReasons: [] },
      contents: { imageCount: 1, scriptCount: 1, regexCount: 0 },
      reviewers: [
        { publisherId: otherPublisherId, displayName: '墨轩', username: 'moxuan' },
        { publisherId, displayName: 'Snow Studio', username: 'snowstudio' },
      ],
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
    ['README', { kind: 'readme' }, MAX_README_PREVIEW_BYTES],
    ['style', { kind: 'style', path: 'assets/theme.css' }, WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES],
  ] as const)('enforces the %s preview limit in UTF-8 bytes', (_label, identity, maxBytes) => {
    const valid = '界'.repeat(Math.floor(maxBytes / 3));
    const oversized = `${valid}界`;

    expect(reviewSubmissionSectionTransportSchemaV3.safeParse({
      ...identity,
      ...(identity.kind === 'entry' ? { contentVersion: 1 } : {}),
      preview: valid,
      sourceByteLength: Buffer.byteLength(valid, 'utf8'),
      truncated: false,
    }).success).toBe(true);
    expect(oversized.length).toBeLessThan(maxBytes);
    expect(reviewSubmissionSectionTransportSchemaV3.safeParse({
      ...identity,
      ...(identity.kind === 'entry' ? { contentVersion: 1 } : {}),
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

    expect(reviewSubmissionSectionTransportSchemaV3.safeParse({
      ...entry,
      contentVersion: 1,
      sourceByteLength: 4,
      truncated: false,
    }).success).toBe(false);
    expect(reviewSubmissionSectionTransportSchemaV3.safeParse({
      ...entry,
      contentVersion: 1,
      sourceByteLength: 2,
      truncated: true,
    }).success).toBe(false);
    expect(reviewSubmissionSectionTransportSchemaV3.safeParse({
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
      submission: { owner: { kind: 'community', publisherId } },
      publisher: { publisherId, displayName: 'Snow Studio', username: 'snowstudio' },
      baseVersion: '0.9.0',
    });
    expect(queue.lanes).toEqual({ waiting: 1, overdue: 1, stale: 0, scripts: 1 });
    expect(queue.allowedPackageTypes).toEqual(['mod']);
    expect(serialized).not.toContain('profileId');
    expect(serialized).not.toContain(ids.viewer);
    expect(serialized).not.toContain(ids.otherViewer);
  });

  it('marks the viewer among the reviewers who have a submission open', () => {
    expect(projectReviewQueueTransport(internalQueue(), viewer()).items[0]?.reviewers).toEqual([
      { publisherId: otherPublisherId, displayName: '墨轩', username: 'moxuan', viewer: false },
      { publisherId, displayName: 'Snow Studio', username: 'snowstudio', viewer: true },
    ]);
  });

  it('projects queue filters from the current reviewer capabilities', () => {
    expect(projectReviewQueueTransport(internalQueue(), viewer(['moderator'])))
      .toMatchObject({ allowedPackageTypes: ['mod'] });
    expect(projectReviewQueueTransport(internalQueue(), viewer(['admin'])))
      .toMatchObject({ allowedPackageTypes: ['mod', 'dlc'] });
  });

  it('projects the reviewer role while keeping the internal audit identity private', () => {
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

    expect(projected.reviewer).toEqual({ role: 'moderator' });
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
          submission: {
            ...projectReviewQueueTransport(internalQueue(), viewer()).items[0]!.submission,
            ownerProfileId: ids.otherViewer,
          },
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

  it('rejects the shipped queue bytes, which the desk refreshes past', () => {
    // A first-party page projection (schema-evolution.md §2.1): the queue changed in place, so
    // bytes from the shipped writer, flat rows without lanes, publisher names or checks, fail
    // closed and the desk reloads.
    expect(reviewQueueTransportResponseSchemaV1.safeParse(JSON.parse(
      `{"schemaVersion":1,"data":{"allowedPackageTypes":["mod"],"items":[{"submissionId":"${lineage.submissionId}","packageId":"mod:${publisherId}.snow","version":"1.0.0","packageType":"mod","displayName":"Snow","owner":{"kind":"community","publisherId":"${publisherId}"},"submittedAt":"2026-07-19T00:00:00.000Z"}],"nextCursor":null}}`,
    )).success).toBe(false);
  });

  it('names a MOD row by its publisher and an official DLC row by none', () => {
    const queue = projectReviewQueueTransport(internalQueue(), viewer(['admin']));
    const row = queue.items[0]!;
    expect(reviewQueueTransportResponseSchemaV1.safeParse({
      schemaVersion: 1,
      data: { ...queue, items: [{ ...row, publisher: null }] },
    }).success).toBe(false);
  });

  it('requires current entry summary fields in section responses', () => {
    const current = {
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a0b',
      type: 'worldbook',
      label: '青丘狐族',
      position: 1,
      enabled: true,
      excludeRecursion: null,
      preventRecursion: null,
      recursionWarning: false,
    };
    const parsedCurrent = reviewSubmissionSectionTransportSchemaV3.parse({
      kind: 'entries',
      contentVersion: 1,
      items: [current],
      total: 1,
      nextOffset: null,
    });
    if (parsedCurrent.kind !== 'entries') throw new Error('Expected entries section');
    expect(parsedCurrent.items[0]).toEqual(current);
    expect(reviewSubmissionSectionTransportSchemaV3.safeParse({
      kind: 'entries', contentVersion: 1, items: [{ ...current, enabled: undefined }],
      total: 1, nextOffset: null,
    }).success).toBe(false);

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
    const parsedExplicit = reviewSubmissionSectionTransportSchemaV3.parse({
      kind: 'entries',
      contentVersion: 1,
      items: [explicit],
      total: 1,
      nextOffset: null,
    });
    if (parsedExplicit.kind !== 'entries') throw new Error('Expected entries');
    expect(parsedExplicit.items[0]).toEqual(explicit);
  });
});

const sectionEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a0b';

describe('current review read codecs', () => {
  it('accepts bounded bundled sections and rejects raw entry sections in the detail overview', () => {
    const initialSections = reviewSubmissionDetailTransportSchemaV4.shape.initialSections;
    expect(initialSections.safeParse([
      { kind: 'readme', preview: '# Snow', sourceByteLength: 6, truncated: false },
    ]).success).toBe(true);
    expect(initialSections.safeParse([{
      kind: 'entry', contentVersion: 1, entryId: sectionEntryId, type: 'worldbook',
      preview: '{}', sourceByteLength: 2, truncated: false,
    }]).success).toBe(false);
  });

  it('admits script entry summaries only at entry-content 2 in section v3', () => {
    const scriptSection = {
      kind: 'entries',
      contentVersion: 2,
      items: [{
        entryId: sectionEntryId, type: 'script', label: 'Round counter', position: 0, enabled: false,
        excludeRecursion: null, preventRecursion: null, recursionWarning: false,
      }],
      total: 1,
      nextOffset: null,
    };
    expect(reviewSubmissionSectionTransportCodec.decode({ schemaVersion: 3, data: scriptSection }).data)
      .toEqual(scriptSection);
    for (const contentVersion of [1, 3]) {
      expect(reviewSubmissionSectionTransportCodec.safeDecode({
        schemaVersion: 3, data: { ...scriptSection, contentVersion },
      }).success).toBe(false);
    }
    const scriptEntrySection = {
      kind: 'entry', contentVersion: 2, entryId: sectionEntryId, type: 'script', preview: '{}', sourceByteLength: 2,
      truncated: false,
    };
    expect(reviewSubmissionSectionTransportCodec.safeDecode({ schemaVersion: 3, data: scriptEntrySection }).success)
      .toBe(true);
  });

  it('retains tagged historical Submission content in current section responses', () => {
    const legacyEntrySection = {
      kind: 'entries',
      contentVersion: 1,
      items: [{
        entryId: sectionEntryId, type: 'worldbook', label: 'Old Worldbook', position: 0, enabled: true,
        excludeRecursion: null, preventRecursion: null, recursionWarning: false,
      }],
      total: 1,
      nextOffset: null,
    };
    expect(reviewSubmissionSectionTransportCodec.safeDecode({
      schemaVersion: 3, data: legacyEntrySection,
    }).success).toBe(true);
  });

  it('bounds asset previews by the normalized image limits', () => {
    const preview = {
      origin: 'draft_private', mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE, height: 1, byteLength: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
    };
    const section = (overrides: Readonly<Record<string, unknown>>) => ({
      schemaVersion: 3,
      data: {
        kind: 'assets',
        items: [{
          assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789a0c',
          asset: { label: 'Cover', path: 'assets/cover.webp', preview: { ...preview, ...overrides } },
        }],
        total: 1,
        nextOffset: null,
      },
    });
    expect(reviewSubmissionSectionTransportCodec.safeDecode(section({})).success).toBe(true);
    for (const overrides of [
      { width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1 },
      { height: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1 },
      { byteLength: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES + 1 },
      { mimeType: 'image/png' },
    ]) {
      expect(reviewSubmissionSectionTransportCodec.safeDecode(section(overrides)).success).toBe(false);
    }
  });
});

describe('role-only review decision transport', () => {
  it('round-trips the current-only v2 response and rejects v1 and future responses', () => {
    const current = '{"schemaVersion":2,"data":{"reviewer":{"role":"moderator"},"decidedAt":"2026-08-28T00:00:00.000Z","outcome":"rejected","reason":"Needs changes","feedbackCount":0}}';
    const decoded = decodeFrozenBytes(reviewDecisionTransportCodec, current);
    expect(decoded.data.reviewer).toEqual({ role: 'moderator' });
    expect(reviewDecisionTransportCodec.encode(decoded.data)).toEqual(JSON.parse(current));
    // No server writes v1 any more and no response is persisted; a stale one fails closed.
    const retiredV1 = '{"schemaVersion":1,"data":{"reviewer":{"role":"moderator","label":"审核员"},"decidedAt":"2026-08-28T00:00:00.000Z","outcome":"rejected","reason":"Needs changes","feedbackCount":0}}';
    expect(reviewDecisionTransportCodec.safeDecodeJson(retiredV1).success).toBe(false);
    expect(reviewDecisionTransportCodec.safeDecode({ ...decoded, schemaVersion: 3 }).success).toBe(false);
  });
});

describe('review decision command v1', () => {
  const mutationToken = `review_cas_v1_${'a'.repeat(43)}`;
  const frozenApproveV1 = `{"schemaVersion":1,"data":{"mutationToken":"${mutationToken}","action":"approve","note":null}}`;
  const frozenRejectV1 = `{"schemaVersion":1,"data":{"mutationToken":"${mutationToken}","action":"reject","reason":"Needs changes","feedback":[{"message":"Clarify","locator":{"area":"package","target":{"kind":"package"},"pointer":"/summary"},"relatedLocators":[]}]}}`;

  it('reads shipped command bytes that predate the analysis view token', () => {
    const approve = decodeFrozenBytes(reviewDecisionTransportCommandSchemaV1, frozenApproveV1);
    expect(approve.data).toEqual({ mutationToken, action: 'approve', note: null });
    const reject = decodeFrozenBytes(reviewDecisionTransportCommandSchemaV1, frozenRejectV1);
    expect(reject.data).not.toHaveProperty('analysisViewToken');
    expect(reviewDecisionRequestCommandSchemaV1.parse({ submissionId: ids.submission, ...reject.data }))
      .toMatchObject({ submissionId: ids.submission, action: 'reject', reason: 'Needs changes' });
  });

  it('carries a well-formed analysis view token and rejects a malformed one', () => {
    const shown = JSON.parse(frozenApproveV1) as { schemaVersion: 1; data: Record<string, unknown> };
    const withToken = { ...shown, data: { ...shown.data, analysisViewToken: 'opaque_analysis-view_1' } };
    expect(reviewDecisionTransportCommandSchemaV1.parse(withToken).data)
      .toMatchObject({ analysisViewToken: 'opaque_analysis-view_1' });
    expect(reviewDecisionRequestCommandSchemaV1.parse({ submissionId: ids.submission, ...withToken.data }))
      .toMatchObject({ analysisViewToken: 'opaque_analysis-view_1' });
    for (const analysisViewToken of ['', 'has space', 'x'.repeat(257), null, 7]) {
      const malformed = { ...shown, data: { ...shown.data, analysisViewToken } };
      expect(reviewDecisionTransportCommandSchemaV1.safeParse(malformed).success).toBe(false);
      expect(reviewDecisionRequestCommandSchemaV1.safeParse({
        submissionId: ids.submission,
        ...malformed.data,
      }).success).toBe(false);
    }
  });
});

/** Current bounded diff bytes for entry-content 1. */
const reviewDiffV2 = `{"schemaVersion":2,"data":{"contentVersion":1,"isInitialRelease":false,"baselinePackage":{"type":"mod","id":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","name":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","version":"1.0.0","displayName":"Snow","publisherId":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"currentPackage":{"type":"mod","id":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","name":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","version":"1.1.0","displayName":"Snow","publisherId":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"packageChanges":[{"kind":"changed","pointer":"/summary","before":"Old","after":"New"}],"relationChanges":[],"entryChanges":[{"kind":"changed","entryId":"entry_01890d57-02d8-7cc1-98a1-123456789ac3","beforeType":"regex","afterType":"regex","beforeIndex":0,"afterIndex":0,"moved":false,"fieldChangeCount":1,"fieldChanges":[{"kind":"changed","pointer":"/content/findRegex"}],"fieldChangesTruncated":false}],"assetChanges":[],"readmeChange":null,"styleChanges":[],"summary":{"packageFieldChanges":1,"relationChanges":0,"entryChanges":1,"assetChanges":0,"textFileChanges":0},"sections":{"packageChanges":{"totalCount":1,"visibleCount":1,"truncated":false},"relationChanges":{"totalCount":0,"visibleCount":0,"truncated":false},"entryChanges":{"totalCount":1,"visibleCount":1,"truncated":false},"entryFieldChanges":{"totalCount":1,"visibleCount":1,"truncated":false},"valueChanges":{"totalCount":1,"visibleCount":1,"truncated":false},"assetChanges":{"totalCount":0,"visibleCount":0,"truncated":false},"styleChanges":{"totalCount":0,"visibleCount":0,"truncated":false}}}}`;

describe('current review diff and raw entry envelopes', () => {
  it('keeps script diff kinds bound to their entry-content version', () => {
    const decoded = reviewDiffDataTransportCodec.decode(JSON.parse(reviewDiffV2));
    expect(decoded.schemaVersion).toBe(2);
    expect(decoded.data.contentVersion).toBe(1);
    expect(decoded.data.entryChanges[0]).toMatchObject({ beforeType: 'regex', afterType: 'regex' });
    const scriptDiff = {
      ...decoded.data,
      contentVersion: 2,
      entryChanges: [{ ...decoded.data.entryChanges[0], beforeType: 'script', afterType: 'script' }],
    };
    expect(reviewDiffDataTransportCodec.decode({ schemaVersion: 2, data: scriptDiff }).data).toEqual(scriptDiff);
    expect(reviewDiffDataTransportCodec.safeDecode({
      schemaVersion: 2, data: { ...scriptDiff, contentVersion: 1 },
    }).success).toBe(false);
    expect(reviewDiffDataTransportCodec.safeDecode({ schemaVersion: 1, data: scriptDiff }).success).toBe(false);
    expect(reviewDiffDataTransportCodec.safeDecode({ schemaVersion: 3, data: decoded.data }).success).toBe(false);
  });

  it('keeps script raw entries bound to their entry-content version', () => {
    const rawV2 = `{"schemaVersion":2,"data":{"contentVersion":1,"entryId":"${sectionEntryId}","type":"worldbook","content":{"unvalidated":true}}}`;
    const decoded = reviewSubmissionEntryRawTransportCodec.decode(JSON.parse(rawV2));
    expect(decoded).toEqual({
      schemaVersion: 2,
      data: { contentVersion: 1, entryId: sectionEntryId, type: 'worldbook', content: { unvalidated: true } },
    });
    const script = { contentVersion: 2, entryId: sectionEntryId, type: 'script', content: { name: 'Round counter' } };
    expect(reviewSubmissionEntryRawTransportCodec.decode({ schemaVersion: 2, data: script }).data).toEqual(script);
    expect(reviewSubmissionEntryRawTransportCodec.safeDecode({
      schemaVersion: 2, data: { ...script, contentVersion: 1 },
    }).success).toBe(false);
    expect(reviewSubmissionEntryRawTransportCodec.safeDecode({ schemaVersion: 1, data: script }).success).toBe(false);
  });
});
