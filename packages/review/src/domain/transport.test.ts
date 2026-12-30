import { describe, expect, it } from 'vitest';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { MAX_README_PREVIEW_BYTES } from '@daoyuan/domain/readme-preview/limits';

import {
  WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES,
  reviewQueueTransportResponseSchemaV1,
  reviewDecisionTransportCodec,
  reviewDecisionTransportCommandSchemaV1,
  reviewSubmissionDetailTransportSchemaV4,
  reviewSubmissionSectionTransportCodec,
  reviewSubmissionSectionTransportSchemaV3,
  parseReviewDiffChangeSearch,
  reviewDiffDataTransportCodec,
  reviewedEntryContent,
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
    unavailable: [],
    nextCursor: null,
  };
}

describe('Workshop review browser transport', () => {
  it.each([
    ['entry', {
      kind: 'entry',
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a0b',
      type: 'worldbook',
      operation: 'add',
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

  it.each([
    ['an entry whose source length is too long', 4, false],
    ['an entry truncated below its preview', 2, true],
  ] as const)('rejects %s for its preview', (_case, sourceByteLength, truncated) => {
    expect(reviewSubmissionSectionTransportSchemaV3.safeParse({
      kind: 'entry',
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a0b',
      type: 'worldbook',
      operation: 'add',
      contentVersion: 1,
      preview: '界',
      sourceByteLength,
      truncated,
    }).success).toBe(false);
  });

  it('rejects a truncated README without a preview', () => {
    expect(reviewSubmissionSectionTransportSchemaV3.safeParse({
      kind: 'readme',
      preview: null,
      sourceByteLength: 1,
      truncated: true,
    }).success).toBe(false);
  });

  it('projects owner visibility without any profile identifier', () => {
    const queue = projectReviewQueueTransport(internalQueue(), viewer(), ['mod']);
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
    expect(serialized).not.toContain('profileId');
    expect(serialized).not.toContain(ids.viewer);
    expect(serialized).not.toContain(ids.otherViewer);
  });

  it('marks the viewer among the reviewers who have a submission open', () => {
    expect(projectReviewQueueTransport(internalQueue(), viewer(), ['mod']).items[0]?.reviewers).toEqual([
      { publisherId: otherPublisherId, displayName: '墨轩', username: 'moxuan', viewer: false },
      { publisherId, displayName: 'Snow Studio', username: 'snowstudio', viewer: true },
    ]);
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
    const queue = projectReviewQueueTransport(internalQueue(), viewer(), ['mod']);
    expect(reviewQueueTransportResponseSchemaV1.parse({
      schemaVersion: 1,
      additiveEnvelopeField: true,
      data: {
        ...queue,
        additiveDataField: true,
        items: [{
          ...queue.items[0],
          submission: { ...queue.items[0]!.submission, ownerProfileId: ids.otherViewer },
        }],
      },
    })).toEqual({ schemaVersion: 1, data: queue });
    expect(reviewQueueTransportResponseSchemaV1.safeParse({ schemaVersion: 2, data: queue }).success).toBe(false);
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
    const queue = projectReviewQueueTransport(internalQueue(), viewer(['admin']), ['mod', 'dlc']);
    const row = queue.items[0]!;
    expect(reviewQueueTransportResponseSchemaV1.safeParse({
      schemaVersion: 1,
      data: { ...queue, items: [{ ...row, publisher: null }] },
    }).success).toBe(false);
  });

  const entrySummary = {
    entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a0b',
    type: 'worldbook',
    operation: 'add',
    label: '青丘狐族',
    position: 1,
    enabled: true,
    excludeRecursion: null,
    preventRecursion: null,
    recursionWarning: false,
  };
  const entriesSection = (item: Readonly<Record<string, unknown>>) => ({
    kind: 'entries', contentVersion: 1, items: [item], total: 1, nextOffset: null,
  });

  it.each([
    ['without recursion settings', entrySummary],
    ['with explicit recursion settings', {
      ...entrySummary, label: '递归条目', position: 2, excludeRecursion: false, preventRecursion: true, recursionWarning: true,
    }],
  ])('keeps an entry summary %s in section responses', (_case, item) => {
    expect(reviewSubmissionSectionTransportSchemaV3.parse(entriesSection(item))).toEqual(entriesSection(item));
  });

  it('requires the enabled state of an entry summary', () => {
    expect(reviewSubmissionSectionTransportSchemaV3.safeParse(entriesSection({ ...entrySummary, enabled: undefined }))
      .success).toBe(false);
  });

  it('requires every entry summary to state its operation', () => {
    expect(reviewSubmissionSectionTransportSchemaV3.safeParse(entriesSection({ ...entrySummary, operation: undefined }))
      .success).toBe(false);
  });

  it('admits an in-place replacement summary only where entries state operations', () => {
    const replacement = {
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a0c',
      type: 'worldbook',
      operation: 'replace',
      target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow_field' },
      position: 2,
    };
    const section = { kind: 'entries', contentVersion: 4, items: [replacement], total: 1, nextOffset: null };
    expect(reviewSubmissionSectionTransportSchemaV3.parse(section)).toEqual(section);
    expect(reviewSubmissionSectionTransportSchemaV3.safeParse({ ...section, contentVersion: 3 }).success).toBe(false);
    // A replacement must name a target of its own kind.
    expect(reviewSubmissionSectionTransportSchemaV3.safeParse({
      ...section,
      items: [{ ...replacement, target: { packageId: 'daoyuan.core', entryId: 'not a built-in' } }],
    }).success).toBe(false);
    expect(reviewSubmissionSectionTransportSchemaV3.safeParse({
      kind: 'entry', contentVersion: 3, entryId: replacement.entryId, type: 'worldbook', operation: 'replace',
      preview: '{}', sourceByteLength: 2, truncated: false,
    }).success).toBe(false);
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

  it('admits script entry summaries from entry-content 2 in section v3', () => {
    const scriptSection = {
      kind: 'entries',
      contentVersion: 2,
      items: [{
        entryId: sectionEntryId, type: 'script', operation: 'add', label: 'Round counter', position: 0, enabled: false,
        excludeRecursion: null, preventRecursion: null, recursionWarning: false,
      }],
      total: 1,
      nextOffset: null,
    };
    expect(reviewSubmissionSectionTransportCodec.decode({ schemaVersion: 3, data: scriptSection }).data)
      .toEqual(scriptSection);
    for (const contentVersion of [1, 6]) {
      expect(reviewSubmissionSectionTransportCodec.safeDecode({
        schemaVersion: 3, data: { ...scriptSection, contentVersion },
      }).success).toBe(false);
    }
    const scriptEntrySection = {
      kind: 'entry', contentVersion: 2, entryId: sectionEntryId, type: 'script', operation: 'add', preview: '{}',
      sourceByteLength: 2, truncated: false,
    };
    expect(reviewSubmissionSectionTransportCodec.safeDecode({ schemaVersion: 3, data: scriptEntrySection }).success)
      .toBe(true);
  });

  it('retains tagged historical Submission content in current section responses', () => {
    const legacyEntrySection = {
      kind: 'entries',
      contentVersion: 1,
      items: [{
        entryId: sectionEntryId, type: 'worldbook', operation: 'add', label: 'Old Worldbook', position: 0, enabled: true,
        excludeRecursion: null, preventRecursion: null, recursionWarning: false,
      }],
      total: 1,
      nextOffset: null,
    };
    expect(reviewSubmissionSectionTransportCodec.safeDecode({
      schemaVersion: 3, data: legacyEntrySection,
    }).success).toBe(true);
  });

  const assetPreview = {
    origin: 'draft_private', mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
    width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE, height: 1, byteLength: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  };
  const assetSection = (overrides: Readonly<Record<string, unknown>>) => ({
    schemaVersion: 3,
    data: {
      kind: 'assets',
      items: [{
        assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789a0c',
        asset: { label: 'Cover', path: 'assets/cover.webp', preview: { ...assetPreview, ...overrides } },
      }],
      total: 1,
      nextOffset: null,
    },
  });

  it('accepts an asset preview at the normalized image limits', () => {
    expect(reviewSubmissionSectionTransportCodec.safeDecode(assetSection({})).success).toBe(true);
  });

  it.each([
    { width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1 },
    { height: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1 },
    { byteLength: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES + 1 },
    { mimeType: 'image/png' },
  ])('rejects an asset preview past the normalized image limits: %o', (overrides) => {
    expect(reviewSubmissionSectionTransportCodec.safeDecode(assetSection(overrides)).success).toBe(false);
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
    expect(reject.data).toMatchObject({ action: 'reject', reason: 'Needs changes' });
  });

  const shownApproval = JSON.parse(frozenApproveV1) as { schemaVersion: 1; data: Record<string, unknown> };

  it('carries a well-formed analysis view token', () => {
    const withToken = { ...shownApproval, data: { ...shownApproval.data, analysisViewToken: 'opaque_analysis-view_1' } };
    expect(reviewDecisionTransportCommandSchemaV1.parse(withToken).data)
      .toMatchObject({ analysisViewToken: 'opaque_analysis-view_1' });
  });

  it.each(['', 'has space', 'x'.repeat(257), null, 7])('rejects the malformed analysis view token %j', (analysisViewToken) => {
    const malformed = { ...shownApproval, data: { ...shownApproval.data, analysisViewToken } };
    expect(reviewDecisionTransportCommandSchemaV1.safeParse(malformed).success).toBe(false);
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

  it('states which visible entry changes are replacements, defaulting to none', () => {
    const decoded = reviewDiffDataTransportCodec.decode(JSON.parse(reviewDiffV2));
    expect(decoded.data.replacements).toEqual([]);
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.snow_filter' };
    const entryId = decoded.data.entryChanges[0]!.entryId;
    const withReplacement = { ...decoded.data, replacements: [{ entryId, before: null, after: { target } }] };
    expect(reviewDiffDataTransportCodec.decode({ schemaVersion: 2, data: withReplacement }).data)
      .toEqual(withReplacement);
    for (const replacements of [
      [{ entryId, before: null, after: null }],
      [{ entryId, before: null, after: { target } }, { entryId, before: { target }, after: null }],
    ]) {
      expect(reviewDiffDataTransportCodec.safeDecode({
        schemaVersion: 2, data: { ...decoded.data, replacements },
      }).success).toBe(false);
    }
  });

  it('reads a diff without names or conversions, and holds each converted entry once', () => {
    const { data } = reviewDiffDataTransportCodec.decode(JSON.parse(reviewDiffV2));
    expect(data).toMatchObject({ entryLabels: {}, conversions: [] });
    const ids = ['entry_01890d57-02d8-7cc1-98a1-123456789ac1', 'entry_01890d57-02d8-7cc1-98a1-123456789ac2'];
    const conversion = {
      beforeType: 'worldbook', afterType: 'character', entryIds: ids,
      fields: [{ kind: 'varies', pointer: '/content/worldbook/content' }],
    };
    const decode = (conversions: readonly unknown[]) => (
      reviewDiffDataTransportCodec.safeDecode({ schemaVersion: 2, data: { ...data, conversions } }).success
    );
    expect(decode([conversion])).toBe(true);
    expect(decode([conversion, conversion])).toBe(false);
  });

  it.each([
    ['section=package', { section: 'package' }],
    ['path=README.md', { path: 'README.md' }],
    ['path=assets%2Ftheme.css', { path: 'assets/theme.css' }],
    [`entryId=${sectionEntryId}`, { entryId: sectionEntryId }],
    ['', null],
    ['path=..%2Fsecret', null],
    ['section=package&path=README.md', null],
    ['path=README.md&path=README.md', null],
  ])('reads the diff change query "%s"', (search, query) => {
    expect(parseReviewDiffChangeSearch(new URLSearchParams(search))).toEqual(query);
  });

  it('keeps script raw entries bound to their entry-content version and operation', () => {
    const rawV3 = `{"schemaVersion":3,"data":{"contentVersion":1,"entryId":"${sectionEntryId}","type":"worldbook","operation":"add","content":{"unvalidated":true}}}`;
    const decoded = reviewSubmissionEntryRawTransportCodec.decode(JSON.parse(rawV3));
    expect(decoded).toEqual({
      schemaVersion: 3,
      data: {
        contentVersion: 1, entryId: sectionEntryId, type: 'worldbook', operation: 'add', content: { unvalidated: true },
      },
    });
    const script = {
      contentVersion: 2, entryId: sectionEntryId, type: 'script', operation: 'add', content: { name: 'Round counter' },
    };
    const decodedScript = reviewSubmissionEntryRawTransportCodec.decode({ schemaVersion: 3, data: script }).data;
    expect(decodedScript).toEqual(script);
    expect(reviewedEntryContent(decodedScript)).toEqual({ name: 'Round counter' });
    expect(reviewSubmissionEntryRawTransportCodec.safeDecode({
      schemaVersion: 3, data: { ...script, contentVersion: 1 },
    }).success).toBe(false);
    // Raw entries without an operation are the retired v2 shape.
    const { operation: _operation, ...withoutOperation } = script;
    for (const schemaVersion of [1, 2]) {
      expect(reviewSubmissionEntryRawTransportCodec.safeDecode({ schemaVersion, data: withoutOperation }).success)
        .toBe(false);
    }
    expect(reviewSubmissionEntryRawTransportCodec.safeDecode({ schemaVersion: 3, data: withoutOperation }).success)
      .toBe(false);
  });

  it.each([4, 5])('carries an EC %i replacement with its target, ordered patch and effect', contentVersion => {
    const replacement = {
      contentVersion,
      entryId: sectionEntryId,
      type: 'script',
      operation: 'replace',
      target: { packageId: 'daoyuan.core', entryId: 'daoyuan.script.round_counter' },
      patch: [
        { op: 'test', path: '/content', value: 'let rounds = 0;' },
        { op: 'replace', path: '/content', value: 'let rounds = 1;' },
      ],
    };
    expect(reviewedEntryContent(reviewSubmissionEntryRawTransportCodec.decode({
      schemaVersion: 3,
      data: { ...replacement, effect: { status: 'patched', ownerVersion: '5.2.0', original: { content: 'a' }, result: { content: 'b' } } },
    }).data)).toEqual({ content: 'b' });
    for (const effect of [
      { status: 'original-unavailable' },
      { status: 'patched', ownerVersion: '5.2.0', original: { content: 'let rounds = 0;' }, result: { content: 'let rounds = 1;' } },
      {
        status: 'patch-invalid',
        ownerVersion: '5.2.0',
        original: { content: 'let rounds = 2;' },
        failure: { reason: 'operation-failed', operationIndex: 0, pointer: '/content', message: 'A test operation did not match its target' },
      },
      {
        status: 'patch-invalid',
        ownerVersion: '5.2.0',
        original: {},
        failure: { reason: 'identity-changed', issues: [{ pointer: '/name', message: 'A patch cannot change an identifying field' }] },
      },
    ]) {
      const data = { ...replacement, effect };
      const decoded = reviewSubmissionEntryRawTransportCodec.decode({ schemaVersion: 3, data }).data;
      expect(decoded).toEqual(data);
      // Only a patched result is the reviewed body; the patch never stands in for it.
      expect(reviewedEntryContent(decoded)).toEqual(effect.status === 'patched' ? { content: 'let rounds = 1;' } : null);
    }
    // Entry contents without operations cannot carry a replacement, and the effect is required.
    expect(reviewSubmissionEntryRawTransportCodec.safeDecode({
      schemaVersion: 3, data: { ...replacement, contentVersion: 3, effect: { status: 'original-unavailable' } },
    }).success).toBe(false);
    expect(reviewSubmissionEntryRawTransportCodec.safeDecode({ schemaVersion: 3, data: replacement }).success)
      .toBe(false);
  });
});
