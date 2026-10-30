import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  WORKSHOP_REVIEW_README_PREVIEW_MAX_BYTES,
  WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES,
  reviewQueueTransportResponseSchemaV1,
  reviewDecisionRequestCommandSchemaV1,
  reviewDecisionTransportCodec,
  reviewDecisionTransportCommandSchemaV1,
  reviewSubmissionDetailTransportCodec,
  reviewSubmissionSectionTransportCodec,
  reviewSubmissionSectionTransportSchemaV1,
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

/**
 * Frozen bytes of the review transport writers. The v1 detail and section
 * responses mirror the release-revision key sets exactly; the v2 responses
 * mirror the current writer after the opening-preset additions.
 */
const mutationToken = `review_cas_v1_${'A'.repeat(43)}`;
const sectionEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a0b';
const submissionTransportJson = `{"submissionId":"${ids.submission}","packageId":"${lineage.packageId}","version":"1.0.0","packageType":"mod","displayName":"Snow","owner":{"kind":"community","publisherId":"${publisherId}"},"submittedAt":"2026-07-19T00:00:00.000Z"}`;
const currentPackageJson = `{"type":"mod","id":"${lineage.packageId}","name":"${publisherId}.snow","version":"1.0.0","displayName":"Snow","publisherId":"${publisherId}"}`;
const locatorOptionsJson = '{"entries":[],"assets":[],"styles":[],"relations":{"dependency":[],"conflict":[]},"truncated":false}';
const validationSummaryJson = '{"rulesetVersion":"workshop-v1","summary":{"errorCount":0,"warningCount":0,"infoCount":0,"gate":"passed"},"findingCount":0,"evidence":{"isStale":false,"staleReasons":[]}}';
const diffMetadataJson = `{"isInitialRelease":true,"baselinePackage":null,"currentPackage":${currentPackageJson},"summary":{"packageFieldChanges":0,"relationChanges":0,"entryChanges":0,"assetChanges":0,"textFileChanges":0}}`;
const resolutionJson = '{"resolverVersion":1,"resolvable":true,"compatibleCoreVersions":["1.0.0"],"attemptCount":1,"failedAttemptCount":0}';
const reviewDetailSharedJson = `"submission":${submissionTransportJson},"mutationToken":"${mutationToken}","locatorOptions":${locatorOptionsJson},"validation":${validationSummaryJson},"decision":null,"diff":${diffMetadataJson},"resolution":${resolutionJson}`;
const frozenReviewDetailV1 = `{"schemaVersion":1,"data":{${reviewDetailSharedJson},"contentSummary":{"dependencyCount":1,"conflictCount":0,"entryCount":1,"styleCount":0,"assetCount":0,"hasReadme":false}}}`;
const frozenReviewDetailV2 = `{"schemaVersion":2,"data":{${reviewDetailSharedJson},"contentSummary":{"dependencyCount":1,"conflictCount":0,"entryCount":1,"styleCount":0,"assetCount":0,"hasReadme":false,"openingPresetCount":0},"summary":"一个用于夹具的最小 MOD","tags":["story"],"relations":{"dependencies":[{"relation":"dependency","targetId":"daoyuan.core","range":"^1.0.0"}],"conflicts":[]}}}`;
const frozenReviewSectionV1 = `{"schemaVersion":1,"data":{"kind":"entries","items":[{"entryId":"${sectionEntryId}","type":"worldbook","label":"青丘狐族","position":1}],"total":1,"nextOffset":null}}`;
const frozenReviewSectionV2 = `{"schemaVersion":2,"data":{"kind":"opening-presets","items":[{"entryId":"${sectionEntryId}","displayName":"开局：门派选择","scope":"complete","position":0}],"total":1,"nextOffset":null}}`;

describe('frozen review transport envelopes', () => {
  it('migrates frozen v1 review detail bytes and normalizes the additive v2 fields', () => {
    const decoded = decodeFrozenBytes(reviewSubmissionDetailTransportCodec, frozenReviewDetailV1);

    expect(decoded.schemaVersion).toBe(4);
    // The v1 → v2 migration projects the additive opening-preset fields to empty.
    expect(decoded.data.contentSummary).toEqual({
      dependencyCount: 1,
      conflictCount: 0,
      entryCount: 1,
      styleCount: 0,
      assetCount: 0,
      hasReadme: false,
      openingPresetCount: 0,
    });
    expect(decoded.data.summary).toBe('');
    expect(decoded.data.tags).toEqual([]);
    expect(decoded.data.relations).toEqual({ dependencies: [], conflicts: [] });
    // Pre-existing v1 transport content survives the migration unchanged.
    expect(decoded.data.submission.owner).toEqual({ kind: 'community', publisherId });
  });

  it('reads frozen v2 review detail bytes without reinterpretation', () => {
    const decoded = decodeFrozenBytes(reviewSubmissionDetailTransportCodec, frozenReviewDetailV2);

    expect(decoded.schemaVersion).toBe(4);
    expect(decoded.data.contentSummary.openingPresetCount).toBe(0);
    expect(decoded.data.initialSections).toBeUndefined();
    expect(decoded.data.summary).toBe('一个用于夹具的最小 MOD');
    expect(decoded.data.tags).toEqual(['story']);
    expect(decoded.data.relations.dependencies).toEqual([
      { relation: 'dependency', targetId: 'daoyuan.core', range: '^1.0.0' },
    ]);
  });

  it('accepts bounded bundled sections and rejects raw detail sections in the overview', () => {
    const decoded = decodeFrozenBytes(reviewSubmissionDetailTransportCodec, frozenReviewDetailV2);
    const readme = { kind: 'readme', preview: '# Snow', sourceByteLength: 6, truncated: false };
    expect(reviewSubmissionDetailTransportCodec.decode({
      ...decoded, data: { ...decoded.data, initialSections: [readme] },
    }).data.initialSections).toEqual([readme]);
    expect(reviewSubmissionDetailTransportCodec.safeDecode({
      ...decoded, data: { ...decoded.data, initialSections: [{
        kind: 'entry', entryId: sectionEntryId, type: 'worldbook',
        preview: '{}', sourceByteLength: 2, truncated: false,
      }] },
    }).success).toBe(false);
  });

  it('keeps frozen v1 review section bytes on their historical branch', () => {
    const decoded = decodeFrozenBytes(reviewSubmissionSectionTransportCodec, frozenReviewSectionV1);

    expect(decoded.schemaVersion).toBe(3);
    if (decoded.data.kind !== 'entries') throw new Error('Expected entries section');
    // The shipped v1 entry summary carried four keys; the current reader
    // accepts them and applies only the additive recursion defaults.
    expect(decoded.data.items[0]).toMatchObject({
      entryId: sectionEntryId,
      type: 'worldbook',
      label: '青丘狐族',
      position: 1,
      enabled: true,
    });
    expect(decoded.data.total).toBe(1);
    expect(decoded.data.nextOffset).toBeNull();
  });

  it('reads frozen v2 opening-preset section bytes without reinterpretation', () => {
    const decoded = decodeFrozenBytes(reviewSubmissionSectionTransportCodec, frozenReviewSectionV2);

    expect(decoded.schemaVersion).toBe(3);
    if (decoded.data.kind !== 'opening-presets') throw new Error('Expected opening-presets section');
    expect(decoded.data.items[0]).toMatchObject({
      entryId: sectionEntryId,
      scope: 'complete',
      position: 0,
    });
  });

  it('admits script entry summaries only at entry-content 2 in section v3 and detail v4', () => {
    const scriptSection = {
      kind: 'entries',
      contentVersion: 2,
      items: [{
        entryId: sectionEntryId, type: 'script', label: 'Round counter', position: 0, enabled: false,
      }],
      total: 1,
      nextOffset: null,
    };
    expect(reviewSubmissionSectionTransportCodec.encode(
      reviewSubmissionSectionTransportCodec.decode({ schemaVersion: 3, data: scriptSection }).data,
    ).schemaVersion).toBe(3);
    for (const schemaVersion of [1, 2]) {
      expect(reviewSubmissionSectionTransportCodec.safeDecode({
        schemaVersion, data: scriptSection,
      }).success).toBe(false);
    }
    for (const contentVersion of [1, 3]) {
      expect(reviewSubmissionSectionTransportCodec.safeDecode({
        schemaVersion: 3, data: { ...scriptSection, contentVersion },
      }).success).toBe(false);
    }
    const detail = decodeFrozenBytes(reviewSubmissionDetailTransportCodec, frozenReviewDetailV2);
    const scriptEntrySection = {
      kind: 'entry', contentVersion: 2, entryId: sectionEntryId, type: 'script', preview: '{}', sourceByteLength: 2,
      truncated: false,
    };
    expect(reviewSubmissionSectionTransportCodec.safeDecode({ schemaVersion: 3, data: scriptEntrySection }).success)
      .toBe(true);
    expect(reviewSubmissionSectionTransportCodec.safeDecode({ schemaVersion: 2, data: scriptEntrySection }).success)
      .toBe(false);
    expect(reviewSubmissionSectionTransportCodec.safeDecode({
      schemaVersion: 3, data: { ...scriptEntrySection, contentVersion: 1 },
    }).success).toBe(false);
    expect(reviewSubmissionDetailTransportCodec.decode({ ...detail, schemaVersion: 3 }).data).toEqual(detail.data);
  });

  it('fails closed on future transport envelope versions', () => {
    expect(reviewSubmissionDetailTransportCodec.safeDecode({
      ...decodeFrozenBytes(reviewSubmissionDetailTransportCodec, frozenReviewDetailV2),
      schemaVersion: 5,
    }).success).toBe(false);
    expect(reviewSubmissionSectionTransportCodec.safeDecode({
      ...decodeFrozenBytes(reviewSubmissionSectionTransportCodec, frozenReviewSectionV2),
      schemaVersion: 4,
    }).success).toBe(false);
  });
});


describe('role-only review decision transport', () => {
  it('reads shipped Chinese role labels and writes the role-only v2 response', () => {
    const frozenV1 = '{"schemaVersion":1,"data":{"reviewer":{"role":"moderator","label":"审核员"},"decidedAt":"2026-08-28T00:00:00.000Z","outcome":"rejected","reason":"Needs changes","feedbackCount":0}}';
    const decoded = decodeFrozenBytes(reviewDecisionTransportCodec, frozenV1);
    expect(decoded.data.reviewer).toEqual({ role: 'moderator' });
    expect(reviewDecisionTransportCodec.encode(decoded.data)).toMatchObject({
      schemaVersion: 2, data: { reviewer: { role: 'moderator' } },
    });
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

/** Frozen v1 bounded diff bytes of a script-free release. */
const frozenReviewDiffV1 = `{"schemaVersion":1,"data":{"isInitialRelease":false,"baselinePackage":{"type":"mod","id":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","name":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","version":"1.0.0","displayName":"Snow","publisherId":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"currentPackage":{"type":"mod","id":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","name":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","version":"1.1.0","displayName":"Snow","publisherId":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"packageChanges":[{"kind":"changed","pointer":"/summary","before":"Old","after":"New"}],"relationChanges":[],"entryChanges":[{"kind":"changed","entryId":"entry_01890d57-02d8-7cc1-98a1-123456789ac3","beforeType":"regex","afterType":"regex","beforeIndex":0,"afterIndex":0,"moved":false,"fieldChangeCount":1,"fieldChanges":[{"kind":"changed","pointer":"/content/findRegex"}],"fieldChangesTruncated":false}],"assetChanges":[],"readmeChange":null,"styleChanges":[],"summary":{"packageFieldChanges":1,"relationChanges":0,"entryChanges":1,"assetChanges":0,"textFileChanges":0},"sections":{"packageChanges":{"totalCount":1,"visibleCount":1,"truncated":false},"relationChanges":{"totalCount":0,"visibleCount":0,"truncated":false},"entryChanges":{"totalCount":1,"visibleCount":1,"truncated":false},"entryFieldChanges":{"totalCount":1,"visibleCount":1,"truncated":false},"valueChanges":{"totalCount":1,"visibleCount":1,"truncated":false},"assetChanges":{"totalCount":0,"visibleCount":0,"truncated":false},"styleChanges":{"totalCount":0,"visibleCount":0,"truncated":false}}}}`;

describe('frozen review diff and raw entry envelopes', () => {
  it('reads frozen v1 diff bytes as entry-content 1 and admits script kinds only at entry-content 2', () => {
    const decoded = decodeFrozenBytes(reviewDiffDataTransportCodec, frozenReviewDiffV1);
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

  it('reads frozen v1 raw entry bytes as entry-content 1 and admits script entries only at entry-content 2', () => {
    const frozenRawV1 = `{"schemaVersion":1,"data":{"entryId":"${sectionEntryId}","type":"worldbook","content":{"unvalidated":true}}}`;
    const decoded = decodeFrozenBytes(reviewSubmissionEntryRawTransportCodec, frozenRawV1);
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
