import { describe, expect, it } from 'vitest';

import { materializedAuthoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';
import { MAX_README_PREVIEW_BYTES } from '@daoyuan/domain/readme-preview/limits';
import {
  reviewSubmissionDetailTransportCodec,
  reviewSubmissionSectionTransportCodec,
  WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES,
} from '@daoyuan/review/domain';
import {
  projectValidationSnapshotToSubmissionContent,
  submissionContentCodec,
} from '@daoyuan/domain/submission/content';

import {
  createReviewTestDraft,
  createReviewTestSnapshot,
  reviewPrivateAssetSource,
  reviewTestIds,
  validWorldbook,
} from './__fixtures__/review';
import {
  authorRejectionCasTokenMatches,
  projectAuthorRejectedRevisionTransport,
  projectAuthorSubmissionRejectionTransport,
  projectReviewMarkdownPreview,
  projectReviewResolutionSummaryTransport,
  projectReviewSourcePreview,
  projectReviewSubmissionDetailTransport,
  projectReviewSubmissionSectionTransport,
} from './transport';
import { createStoredSubmissionContent } from '@daoyuan/domain/submission/testing/validation-fixtures';

/** The stored form of test content: Regex/script bodies move to test resources. */
const storedReviewContent = (content: Parameters<typeof createStoredSubmissionContent>[0]) => createStoredSubmissionContent(content).content;

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const viewerProfileId = '01890d57-02d8-7cc1-98a1-123456789a02';
const hash = 'a'.repeat(64);

function reviewDetail(draft = createReviewTestDraft()) {
  const snapshot = createReviewTestSnapshot({
    draft,
    assetSources: Object.fromEntries(Object.keys(draft.assets).map((assetId) => [
      assetId,
      reviewPrivateAssetSource(),
    ])),
  });
  const projected = projectValidationSnapshotToSubmissionContent(snapshot);
  if (!projected.success) throw new TypeError('Expected valid test content');
  const content = projected.data;
  const lineage = {
    submissionId,
    packageRecordId: reviewTestIds.packageRecordId,
    workItemId: reviewTestIds.workItemId,
    snapshotId: reviewTestIds.snapshotId,
    snapshotHash: hash,
    validationRunId: reviewTestIds.validationRunId,
    rulesetVersion: 'workshop-v1',
    reportHash: 'c'.repeat(64),
    contentHash: 'd'.repeat(64),
    packageId: content.package.id,
    version: content.package.version,
  };
  const detail = {
    submission: {
      ...lineage,
      packageType: 'mod',
      displayName: content.package.displayName,
      ownerProfileId: viewerProfileId,
      submittedAt: '2026-07-19T00:00:00.000Z',
    },
    content: submissionContentCodec.encode(storedReviewContent(content)),
    validationReport: {
      schemaVersion: 1,
      data: {
        validationRunId: lineage.validationRunId,
        snapshotId: lineage.snapshotId,
        draftId: reviewTestIds.draftId,
        revision: 7,
        sourceDraftHash: 'e'.repeat(64),
        snapshotHash: lineage.snapshotHash,
        catalogHash: 'f'.repeat(64),
        rulesetVersion: lineage.rulesetVersion,
        status: 'completed',
        findings: [],
        summary: { errorCount: 0, warningCount: 0, infoCount: 0, gate: 'passed' },
      },
    },
    decision: null,
    diff: {
      isInitialRelease: true,
      baselinePackage: null,
      currentPackage: content.package,
      summary: {
        packageFieldChanges: 0,
        relationChanges: 0,
        entryChanges: 0,
        assetChanges: 0,
        textFileChanges: 0,
      },
    },
    resolution: projectReviewResolutionSummaryTransport({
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
    }),
    validationEvidence: { isStale: false, staleReasons: [] },
    publisher: {
      publisherId: `pub_v1_${'a'.repeat(32)}`,
      displayName: '雪原工作室',
      username: 'snowfield',
    },
  } satisfies Parameters<typeof projectReviewSubmissionDetailTransport>[0];
  return detail;
}

function regexEntry(scriptName: string) {
  return {
    type: 'regex' as const,
    operation: 'add' as const,
    content: {
      id: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
      scriptName,
      disabled: false,
      runOnEdit: false,
      findRegex: '\\s+',
      trimStrings: [],
      replaceString: ' ',
      placement: [2 as const],
      substituteRegex: 0,
      minDepth: null,
      maxDepth: null,
      markdownOnly: false,
      promptOnly: false,
    },
  };
}

/** A worldbook entry that excludes and prevents recursion, or neither. */
function worldbookEntry(displayName: string, id: number, recursionGuarded: boolean) {
  return {
    type: 'worldbook' as const,
    operation: 'add' as const,
    content: {
      displayName,
      images: [],
      worldbook: {
        ...validWorldbook(),
        id,
        extensions: {
          ...validWorldbook().extensions,
          exclude_recursion: recursionGuarded,
          prevent_recursion: recursionGuarded,
        },
      },
    },
  };
}

describe('Workshop review server transport', () => {
  it('emits only current detail and section read responses', () => {
    const detail = reviewDetail();
    const current = projectReviewSubmissionDetailTransport(detail);
    const encoded = reviewSubmissionDetailTransportCodec.encode(current);
    expect(encoded.schemaVersion).toBe(4);
    for (const schemaVersion of [1, 2, 3, 5]) {
      expect(reviewSubmissionDetailTransportCodec.safeDecode({ ...encoded, schemaVersion }).success).toBe(false);
    }
    const section = projectReviewSubmissionSectionTransport(detail, { kind: 'package' });
    const sectionEnvelope = reviewSubmissionSectionTransportCodec.encode(section);
    expect(sectionEnvelope.schemaVersion).toBe(3);
    for (const schemaVersion of [1, 2, 4]) {
      expect(reviewSubmissionSectionTransportCodec.safeDecode({ ...sectionEnvelope, schemaVersion }).success).toBe(false);
    }
  });
  it('allows reviewers to browse the full immutable opening preset in a pure-data submission', () => {
    const draft = createReviewTestDraft();
    const presetId = 'entry_01890d57-02d8-7cc1-98a1-123456789af1';
    const preset = { displayName: '青丘开局', scope: 'complete' as const, values: { mode: 'simple' as const, protagonist: { name: '林青', race: '狐族' }, opening: { kind: 'fixed' as const, text: '你来到山门前。' } } };
    draft.entries = {};
    draft.dependencies = {};
    draft.openingPresets = { [presetId]: preset };
    draft.ordering.worldbookOrder = [];
    draft.ordering.regexOrder = [];
    draft.ordering.openingPresetOrder = [presetId];
    const detail = reviewDetail(draft);
    expect(projectReviewSubmissionDetailTransport(detail).contentSummary).toMatchObject({ entryCount: 0, dependencyCount: 0, openingPresetCount: 1 });
    expect(projectReviewSubmissionSectionTransport(detail, { kind: 'opening-presets', offset: 0 })).toMatchObject({ kind: 'opening-presets', items: [{ entryId: presetId, displayName: '青丘开局', scope: 'complete', position: 0 }] });
    expect(projectReviewSubmissionSectionTransport(detail, { kind: 'opening-preset', entryId: presetId })).toEqual({ kind: 'opening-preset', entryId: presetId, preset });
  });
  it('pages the opening presets of a submission that holds 200', () => {
    const draft = createReviewTestDraft();
    const order = Array.from({ length: 200 }, (_, index) => `entry_01890d57-02d8-7cc1-98a2-${String(index).padStart(12, '0')}`);
    draft.openingPresets = Object.fromEntries(order.map(id => [id, { displayName: '青丘', scope: 'partial', values: { protagonist: { race: '狐族' } } }]));
    draft.ordering.openingPresetOrder = order;
    const detail = reviewDetail(draft);
    const read = (offset: number) => {
      const section = projectReviewSubmissionSectionTransport(detail, { kind: 'opening-presets', offset });
      reviewSubmissionSectionTransportCodec.encode(section);
      return section.kind === 'opening-presets' ? section.items.map(({ entryId }) => entryId) : [];
    };
    expect(projectReviewSubmissionDetailTransport(detail).contentSummary.openingPresetCount).toBe(200);
    expect([...read(0), ...read(100)]).toEqual(order);
  });
  it('derives dependency and conflict locator targets only from immutable submission content', () => {
    const draft = createReviewTestDraft();
    draft.conflicts = { 'dlc:daoyuan.rain': '^2.0.0' };
    expect(projectReviewSubmissionDetailTransport(reviewDetail(draft)).locatorOptions.relations).toEqual({
      dependency: [{ id: 'daoyuan.core', label: 'daoyuan.core · ^5.2.0' }],
      conflict: [{ id: 'dlc:daoyuan.rain', label: 'dlc:daoyuan.rain · ^2.0.0' }],
    });
  });
  it('keeps the author rejection CAS opaque and bound to the exact snapshot', () => {
    const rejection = {
      decisionId: '01890d57-02d8-7cc1-98a1-123456789a10',
      submissionId,
      packageRecordId: reviewTestIds.packageRecordId,
      workItemId: reviewTestIds.workItemId,
      snapshotId: reviewTestIds.snapshotId,
      snapshotHash: hash,
      validationRunId: reviewTestIds.validationRunId,
      rulesetVersion: 'workshop-v1',
      reportHash: 'c'.repeat(64),
      contentHash: 'd'.repeat(64),
      packageId: `mod:pub_v1_${'b'.repeat(32)}.snow`,
      version: '1.0.0',
      reason: 'Clarify the summary.',
      feedback: [],
      decidedAt: '2026-07-19T00:10:00.000Z',
    };
    const projected = projectAuthorSubmissionRejectionTransport(rejection);

    expect(projected).toEqual({
      revisionCasToken: expect.stringMatching(/^rejection_cas_v1_/u),
    });
    expect(authorRejectionCasTokenMatches(
      rejection,
      projected.revisionCasToken,
    )).toBe(true);
    expect(authorRejectionCasTokenMatches(
      { ...rejection, snapshotHash: 'f'.repeat(64) },
      projected.revisionCasToken,
    )).toBe(false);
    expect(projectAuthorRejectedRevisionTransport({
      revisedFromSubmissionId: submissionId,
      packageRecordId: reviewTestIds.packageRecordId,
      workItemId: reviewTestIds.workItemId,
      draftId: reviewTestIds.draftId,
      revision: 0,
      reason: rejection.reason,
      feedback: [],
      createdAt: '2026-07-19T00:11:00.000Z',
    })).toEqual({ draftId: reviewTestIds.draftId });
  });

  it('keeps frozen bodies and lineage hashes out of the initial overview', () => {
    const detail = reviewDetail(materializedAuthoringDraftDataSchema.parse({
      ...createReviewTestDraft(),
      readme: 'Private body marker',
    }));
    const overview = projectReviewSubmissionDetailTransport(detail);
    const serialized = JSON.stringify(overview);

    expect(overview.contentSummary).toMatchObject({ entryCount: 1, hasReadme: true });
    expect(overview.diff.summary.entryChanges).toBe(0);
    expect(overview.mutationToken).toMatch(/^review_cas_v1_/u);
    expect(serialized).not.toContain('Private body marker');
    expect(serialized).not.toContain(hash);
    expect(serialized).not.toContain('snapshotHash');
    expect(serialized).not.toContain('packageRecordId');
  });

  it('projects entry pages with reviewer-facing labels', () => {
    const regexEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab9';
    const scriptEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789aba';
    const base = createReviewTestDraft();
    const detail = reviewDetail(materializedAuthoringDraftDataSchema.parse({
      ...base,
      entries: {
        ...base.entries,
        [regexEntryId]: regexEntry('Tidy whitespace'),
        [scriptEntryId]: {
          type: 'script',
          operation: 'add',
          content: {
            name: 'Round counter',
            enabled: false,
            content: 'export const rounds = 0;',
            info: '',
            button: { enabled: true, buttons: [] },
            data: {},
            export_with: { data: true, button: true },
          },
        },
      },
      ordering: {
        openingPresetOrder: [],
        worldbookOrder: [reviewTestIds.entryId],
        regexOrder: [regexEntryId],
        styleOrder: [],
        scriptOrder: [scriptEntryId],
      },
    }));
    const section = projectReviewSubmissionSectionTransport(detail, {
      kind: 'entries',
      offset: 0,
    });

    expect(section).toMatchObject({
      kind: 'entries',
      total: 3,
      items: [
        {
          entryId: reviewTestIds.entryId,
          type: 'worldbook',
          label: 'Snow',
          position: 0,
        },
        {
          entryId: regexEntryId,
          type: 'regex',
          label: 'Tidy whitespace',
          position: 1,
        },
        {
          entryId: scriptEntryId,
          type: 'script',
          label: 'Round counter',
          position: 2,
          enabled: false,
        },
      ],
    });
    expect(projectReviewSubmissionSectionTransport(detail, {
      kind: 'entry',
      entryId: scriptEntryId,
    })).toMatchObject({ kind: 'entry', entryId: scriptEntryId, type: 'script' });
  });

  it('projects one asset metadata page without Blob or storage identities', () => {
    const source = reviewPrivateAssetSource();
    if (source.kind !== 'draft_private') throw new TypeError('Expected private source');
    const detail = reviewDetail(materializedAuthoringDraftDataSchema.parse({
      ...createReviewTestDraft(),
      assets: {
        [reviewTestIds.assetId]: {
          label: 'Snow portrait',
          path: 'assets/snow.webp',
          blobId: source.blobId,
          source: {
            kind: 'draft_private',
            privateObjectId: source.privateObjectId,
            blobId: source.blobId,
          },
        },
      },
    }));
    const section = projectReviewSubmissionSectionTransport(detail, {
      kind: 'assets',
      offset: 0,
    });
    const serialized = JSON.stringify(section);

    expect(section).toMatchObject({ kind: 'assets', total: 1, nextOffset: null });
    expect(serialized).toContain('Snow portrait');
    for (const privateField of ['privateObjectId', 'releaseId', 'blobId', 'sha256']) {
      expect(serialized).not.toContain(privateField);
    }
  });

  it('reduces resolver attempts to bounded counts', () => {
    const projected = reviewDetail().resolution;
    expect(projected).toEqual({
      resolverVersion: 2,
      resolvable: true,
      compatibleCoreVersions: ['5.2.0'],
      attemptCount: 1,
      failedAttemptCount: 0,
      ineligibleReleases: [],
      ineligibleReleaseCount: 0,
    });
  });

  it('names each release that a former card component makes ineligible once, with its components', () => {
    const historicalId = `mod:pub_v1_${'c'.repeat(32)}.frost`;
    const ineligible = (coreVersion: string, componentIds: string[]) => ({
      coreVersion,
      status: 'failed' as const,
      issues: [{
        code: 'RELEASE_INELIGIBLE' as const,
        decisionTrail: [],
        packageId: historicalId,
        version: '1.0.0',
        componentIds,
      }],
    });
    const projected = projectReviewResolutionSummaryTransport({
      resolvable: false,
      compatibleCoreVersions: [],
      attempts: [
        ineligible('5.2.0', ['daoyuan.realm.immortal']),
        ineligible('5.3.0', ['daoyuan.realm.immortal', 'daoyuan.regex.workshop_character_injection']),
      ],
    } as never);
    expect(projected).toMatchObject({
      resolverVersion: 2,
      resolvable: false,
      attemptCount: 2,
      failedAttemptCount: 2,
      ineligibleReleases: [{
        packageId: historicalId,
        version: '1.0.0',
        componentIds: ['daoyuan.realm.immortal', 'daoyuan.regex.workshop_character_injection'],
      }],
      ineligibleReleaseCount: 1,
    });
  });

  it('lists in-place replacements after additions, stating their operation and target', () => {
    const replacementId = 'entry_01890d57-02d8-7cc1-98a1-123456789abb';
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow_field' };
    const patch = [{ op: 'replace' as const, path: '/worldbook/content', value: 'A louder field of snow.' }];
    const base = createReviewTestDraft();
    const detail = reviewDetail(materializedAuthoringDraftDataSchema.parse({
      ...base,
      entries: {
        ...base.entries,
        [replacementId]: { type: 'worldbook', operation: 'replace', target, patch },
      },
    }));

    expect(projectReviewSubmissionSectionTransport(detail, { kind: 'entries', offset: 0 })).toEqual({
      kind: 'entries',
      contentVersion: base.contentVersion,
      total: 2,
      nextOffset: null,
      items: [
        {
          entryId: reviewTestIds.entryId,
          type: 'worldbook',
          operation: 'add',
          label: 'Snow',
          position: 0,
          enabled: true,
          excludeRecursion: false,
          preventRecursion: false,
          recursionWarning: true,
        },
        { entryId: replacementId, type: 'worldbook', operation: 'replace', target, position: 1 },
      ],
    });
    const entry = projectReviewSubmissionSectionTransport(detail, { kind: 'entry', entryId: replacementId });
    expect(entry).toMatchObject({ kind: 'entry', entryId: replacementId, type: 'worldbook', operation: 'replace' });
    expect(entry.kind === 'entry' && JSON.parse(entry.preview)).toEqual({ target, patch });
    expect(projectReviewSubmissionSectionTransport(detail, { kind: 'entry', entryId: reviewTestIds.entryId }))
      .toMatchObject({ operation: 'add' });

    const overview = projectReviewSubmissionDetailTransport(detail);
    expect(overview.contentSummary.entryCount).toBe(2);
    expect(overview.locatorOptions.entries.map(({ id }) => id)).toEqual([reviewTestIds.entryId, replacementId]);
  });

  it('truncates an adversarial 2 MiB README at a UTF-8-safe Markdown block boundary', () => {
    const source = `第一块\n\n${'界'.repeat(700_000)}`;
    const preview = projectReviewMarkdownPreview(source);

    expect(preview.truncated).toBe(true);
    expect(preview.preview).toBe('第一块');
    expect(Buffer.byteLength(preview.preview ?? '', 'utf8'))
      .toBeLessThanOrEqual(MAX_README_PREVIEW_BYTES);
    expect(preview.sourceByteLength).toBe(Buffer.byteLength(source, 'utf8'));
  });

  it('shows a reviewer the public README preview, cut at whole blocks', () => {
    const intro = '第一块';
    const whole = `${intro}\n\n${'界'.repeat(Math.floor((MAX_README_PREVIEW_BYTES - 11) / 3))}`;
    const wholeByteLength = Buffer.byteLength(whole, 'utf8');
    // Review cut README previews at 32 KiB before it shared Registry's projection.
    expect(wholeByteLength).toBeGreaterThan(32 * 1_024);

    expect(projectReviewMarkdownPreview(whole))
      .toEqual({ preview: whole, sourceByteLength: wholeByteLength, truncated: false });
    expect(projectReviewMarkdownPreview(`${whole}\n\n末`)).toEqual({
      preview: whole,
      sourceByteLength: wholeByteLength + 5,
      truncated: true,
    });
    // Under the byte budget, the Markdown node budget still ends the preview at a block.
    const blocks = 'block\n\n'.repeat(3_000);
    expect(projectReviewMarkdownPreview(blocks)).toEqual({
      preview: `${'block\n\n'.repeat(998)}block`,
      sourceByteLength: Buffer.byteLength(blocks, 'utf8'),
      truncated: true,
    });
    expect(projectReviewMarkdownPreview(null))
      .toEqual({ preview: null, sourceByteLength: 0, truncated: false });
  });

  it('bounds escaping-heavy entry and CSS previews without splitting UTF-8', () => {
    const source = `${'<script>&'.repeat(10_000)}${'😀'.repeat(10_000)}`;
    const preview = projectReviewSourcePreview(source);

    expect(preview.truncated).toBe(true);
    expect(Buffer.byteLength(preview.preview, 'utf8'))
      .toBeLessThanOrEqual(WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES);
    expect(preview.preview).not.toContain('\uFFFD');
    expect(source.startsWith(preview.preview)).toBe(true);
  });

  it('projects entry recursion activation status and warnings based on worldbook extensions', () => {
    const draft = createReviewTestDraft();
    const safeEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a11';
    const warningEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a12';
    const regexEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a13';

    draft.entries = {
      [safeEntryId]: worldbookEntry('安全条目', 1, true),
      [warningEntryId]: worldbookEntry('开启递归条目', 2, false),
      [regexEntryId]: regexEntry('正则条目'),
    };

    draft.ordering.worldbookOrder = [safeEntryId, warningEntryId];
    draft.ordering.regexOrder = [regexEntryId];

    const detail = reviewDetail(draft);
    const section = projectReviewSubmissionSectionTransport(detail, {
      kind: 'entries',
      offset: 0,
    });
    expect(section).toMatchObject({
      items: [
        { entryId: safeEntryId, enabled: true, excludeRecursion: true, preventRecursion: true, recursionWarning: false },
        { entryId: warningEntryId, enabled: true, excludeRecursion: false, preventRecursion: false, recursionWarning: true },
        { entryId: regexEntryId, enabled: true, excludeRecursion: null, preventRecursion: null, recursionWarning: false },
      ],
    });

    const projectedDetail = projectReviewSubmissionDetailTransport(detail);
    expect(projectedDetail.summary).toBe(draft.summary);
    expect(projectedDetail.tags).toEqual(draft.tags);
    expect(projectedDetail.relations.dependencies.length).toBe(
      Object.keys(draft.dependencies).length,
    );
  });
});
