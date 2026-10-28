import { describe, expect, it } from 'vitest';

import {
  authoringDraftDataSchema,
  type AuthoringDraftData,
} from '@daoyuan/domain/mod-content';
import { projectReviewDiffDataTransport } from '@daoyuan/domain/content-diff';
import { reviewSubmissionDetailReadModelSchemaV2 } from '@daoyuan/review/domain';
import {
  projectValidationSnapshotToSubmissionContent,
  submissionContentCodec,
  submissionContentDataSchema,
  type SubmissionContentData,
} from '@daoyuan/domain/submission/content';
import {
  createReviewTestDraft,
  createReviewTestSnapshot,
  reviewPrivateAssetSource,
  reviewTestIds,
} from './test-fixtures';

import {
  createReviewDiff,
  createReviewDiffMetadata,
  projectSubmissionForReviewDiff,
} from '@daoyuan/review/content-diff';

const secondEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac1';
const secondAssetHash = 'e'.repeat(64);

function withReviewContent(options: Readonly<{
  version?: string;
  summary?: string;
  tags?: AuthoringDraftData['tags'];
  readme?: string | null;
  style?: string;
  styleOrder?: readonly string[];
  entryOrder?: readonly string[];
  includeSecondEntry?: boolean;
  entryContent?: string;
  assetPath?: string;
  assetHash?: string;
  assetLabel?: string;
  dependencies?: Readonly<Record<string, string>>;
  conflicts?: Readonly<Record<string, string>>;
}> = {}): SubmissionContentData {
  const base = createReviewTestDraft();
  const firstEntry = base.entries[reviewTestIds.entryId];
  if (firstEntry?.type !== 'worldbook') throw new TypeError('Expected Worldbook fixture');
  const includeSecondEntry = options.includeSecondEntry ?? true;
  const secondEntry = {
    type: 'worldbook' as const,
    content: {
      ...firstEntry.content,
      displayName: 'Second',
      worldbook: {
        ...firstEntry.content.worldbook,
        id: 1,
        comment: 'Second',
        content: 'Second entry.',
      },
    },
  };
  const assetHash = options.assetHash ?? 'd'.repeat(64);
  const assetBlobId = `sha256:${assetHash}`;
  const styleOrder = [...(options.styleOrder ?? ['assets/theme.css'])];
  const draft = authoringDraftDataSchema.parse({
    ...base,
    version: options.version ?? '1.0.0',
    summary: options.summary ?? base.summary,
    tags: options.tags ?? base.tags,
    dependencies: options.dependencies ?? base.dependencies,
    conflicts: options.conflicts ?? base.conflicts,
    readme: options.readme === undefined ? '# Snow\n\nOld line.\n' : options.readme,
    styles: styleOrder.includes('assets/theme.css')
      ? { 'assets/theme.css': options.style ?? '.snow { color: white; }\n' }
      : {},
    assets: {
      [reviewTestIds.assetId]: {
        label: options.assetLabel ?? 'Snow',
        path: options.assetPath ?? 'assets/snow.webp',
        blobId: assetBlobId,
        source: {
          kind: 'draft_private',
          privateObjectId: reviewTestIds.privateObjectId,
          blobId: assetBlobId,
        },
      },
    },
    entries: {
      [reviewTestIds.entryId]: {
        ...firstEntry,
        content: {
          ...firstEntry.content,
          worldbook: {
            ...firstEntry.content.worldbook,
            content: options.entryContent ?? firstEntry.content.worldbook.content,
          },
        },
      },
      ...(includeSecondEntry ? { [secondEntryId]: secondEntry } : {}),
    },
    openingPresets: {},
    ordering: {
      openingPresetOrder: [],
      worldbookOrder: [...(options.entryOrder ?? (
        includeSecondEntry
          ? [reviewTestIds.entryId, secondEntryId]
          : [reviewTestIds.entryId]
      ))],
      regexOrder: [],
      styleOrder,
      scriptOrder: [],
    },
  } satisfies AuthoringDraftData);
  const projection = projectValidationSnapshotToSubmissionContent(
    createReviewTestSnapshot({
      draft,
      assetSources: {
        [reviewTestIds.assetId]: reviewPrivateAssetSource({ sha256: assetHash }),
      },
    }),
  );
  if (!projection.success) throw new TypeError('Expected valid submission projection');
  return projection.data;
}

describe('Workshop review diff projection', () => {
  it('includes preset fields and explicit preset ordering without turning them into runtime entries', () => {
    const baseline = withReviewContent();
    const presetId = 'entry_01890d57-02d8-7cc1-98a1-123456789af1';
    const current = structuredClone(baseline);
    current.openingPresets[presetId] = { displayName: '青丘', scope: 'partial', values: { protagonist: { race: '狐族' } } };
    current.ordering.openingPresetOrder = [presetId];
    const diff = createReviewDiff({ baseline, current });
    expect(diff.entryChanges).toEqual([]);
    expect(createReviewDiffMetadata({ baseline, current }).summary).toEqual(diff.summary);
    expect(diff.packageChanges.some((change) => change.pointer === `/openingPresets/${presetId}/displayName`)).toBe(true);
    expect(projectReviewDiffDataTransport(diff).packageChanges).toContainEqual({ kind: 'added', pointer: `/openingPresets/${presetId}/values/protagonist/race`, after: '狐族' });
    expect(diff.packageChanges.some((change) => change.pointer.startsWith('/ordering/openingPresetOrder'))).toBe(true);
    expect(baseline.openingPresets).toEqual({});
    const changed = structuredClone(current);
    changed.openingPresets[presetId] = { displayName: '青丘', scope: 'partial', values: { protagonist: { race: '人族' } } };
    expect(createReviewDiff({ baseline: current, current: changed }).packageChanges).toContainEqual({ kind: 'changed', pointer: `/openingPresets/${presetId}/values/protagonist/race`, before: '狐族', after: '人族' });
    expect(createReviewDiff({ baseline: current, current: baseline }).packageChanges.some((change) => change.kind === 'removed' && change.pointer === `/openingPresets/${presetId}/displayName`)).toBe(true);
    const secondPresetId = 'entry_01890d57-02d8-7cc1-98a1-123456789af2';
    current.openingPresets[secondPresetId] = { displayName: '另一套', scope: 'partial', values: { protagonist: { gender: '女' } } };
    current.ordering.openingPresetOrder = [presetId, secondPresetId];
    const reordered = structuredClone(current);
    reordered.ordering.openingPresetOrder.reverse();
    const orderOnly = createReviewDiff({ baseline: current, current: reordered });
    expect(orderOnly.packageChanges.length).toBeGreaterThan(0);
    expect(orderOnly.packageChanges.every((change) => change.pointer.startsWith('/ordering/openingPresetOrder'))).toBe(true);
    for (const input of [
      { baseline: current, current: changed },
      { baseline: current, current: baseline },
      { baseline: current, current: reordered },
    ]) {
      expect(createReviewDiffMetadata(input).summary).toEqual(createReviewDiff(input).summary);
    }
  });
  it('supports a pure-preset first release with no runtime entries or runtime dependencies', () => {
    const current = withReviewContent();
    const presetId = 'entry_01890d57-02d8-7cc1-98a1-123456789af1';
    current.entries = {};
    current.dependencies = {};
    current.ordering.worldbookOrder = [];
    current.ordering.regexOrder = [];
    current.openingPresets = { [presetId]: { displayName: '衣着', scope: 'partial', values: { companion: { clothing: '青衫' } } } };
    current.ordering.openingPresetOrder = [presetId];
    const diff = createReviewDiff({ baseline: null, current });
    expect(diff.entryChanges).toEqual([]);
    expect(diff.packageChanges.some((change) => change.pointer.startsWith('/openingPresets/'))).toBe(true);
  });
  it('shows script code, buttons, settings and replaced data as entry field changes', () => {
    const scriptId = 'entry_01890d57-02d8-7cc1-98a1-123456789ad1';
    const scriptBody = {
      name: 'Round counter',
      enabled: false,
      content: 'let rounds = 0;\n',
      info: 'Counts rounds.',
      button: { enabled: true, buttons: [{ name: 'Reset', visible: true }] },
      data: { rounds: 0, mode: 'fast' },
      export_with: { data: true, button: true },
    };
    const baseline = withReviewContent();
    baseline.entries[scriptId] = { type: 'script', content: scriptBody };
    baseline.ordering.scriptOrder = [scriptId];
    const current = structuredClone(baseline);
    current.entries[scriptId] = {
      type: 'script',
      content: {
        ...scriptBody,
        enabled: true,
        content: 'let rounds = 1;\n',
        button: { enabled: true, buttons: [{ name: 'Restart', visible: false }] },
        data: { rounds: 5 },
        export_with: { data: false, button: true },
      },
    };

    const diff = createReviewDiff({ baseline, current });
    expect(diff.entryChanges).toHaveLength(1);
    const [change] = diff.entryChanges;
    if (change?.kind !== 'changed') throw new TypeError('Expected a changed script entry');
    expect(change).toMatchObject({ entryId: scriptId, beforeType: 'script', afterType: 'script', moved: false });
    expect(change.fields).toEqual(expect.arrayContaining([
      { kind: 'changed', pointer: '/content/content', before: 'let rounds = 0;\n', after: 'let rounds = 1;\n' },
      { kind: 'changed', pointer: '/content/enabled', before: false, after: true },
      { kind: 'changed', pointer: '/content/export_with/data', before: true, after: false },
      { kind: 'changed', pointer: '/content/data/rounds', before: 0, after: 5 },
      { kind: 'removed', pointer: '/content/data/mode', before: 'fast' },
    ]));
    // Buttons have no identity; an edited list is shown whole at its pointer.
    expect(change.fields).toContainEqual({
      kind: 'changed',
      pointer: '/content/button/buttons',
      before: [{ name: 'Reset', visible: true }],
      after: [{ name: 'Restart', visible: false }],
    });
    expect(createReviewDiffMetadata({ baseline, current }).summary).toEqual(diff.summary);

    const transport = projectReviewDiffDataTransport(diff);
    expect(transport.entryChanges).toEqual([expect.objectContaining({
      entryId: scriptId, kind: 'changed', beforeType: 'script', afterType: 'script',
    })]);

    const added = createReviewDiff({ baseline: withReviewContent(), current: baseline });
    expect(added.entryChanges).toContainEqual(expect.objectContaining({
      kind: 'added', entryId: scriptId, after: { entryId: scriptId, type: 'script', content: scriptBody },
    }));
    const orderOnly = structuredClone(baseline);
    const secondScriptId = 'entry_01890d57-02d8-7cc1-98a1-123456789ad2';
    orderOnly.entries[secondScriptId] = { type: 'script', content: { ...scriptBody, name: 'Second' } };
    orderOnly.ordering.scriptOrder = [scriptId, secondScriptId];
    const reordered = structuredClone(orderOnly);
    reordered.ordering.scriptOrder = [secondScriptId, scriptId];
    // Equal button lists are not changes, so a reorder reports only moves.
    expect(createReviewDiff({ baseline: orderOnly, current: structuredClone(orderOnly) }).entryChanges).toEqual([]);
    const moves = createReviewDiff({ baseline: orderOnly, current: reordered }).entryChanges;
    expect(moves.length).toBeGreaterThan(0);
    for (const move of moves) {
      expect(move).toMatchObject({ kind: 'changed', beforeType: 'script', fields: [] });
    }
    expect(moves.some((move) => move.kind === 'changed' && move.moved)).toBe(true);
  });

  it('sorts identity collections without mutating the immutable submission', () => {
    const submission = withReviewContent();
    const before = structuredClone(submission);

    const projection = projectSubmissionForReviewDiff(submission);

    expect(projection.entries.map(({ entryId }) => entryId)).toEqual([
      reviewTestIds.entryId,
      secondEntryId,
    ]);
    expect(projection.assets).toHaveLength(1);
    expect(submission).toEqual(before);
  });
});

describe('Workshop review overview diff metadata', () => {
  it.each([
    ['initial release', null, withReviewContent()],
    ['unchanged release', withReviewContent(), withReviewContent()],
    ['changed content', withReviewContent(), withReviewContent({
      summary: 'Updated summary', tags: ['story'], entryContent: 'Rewritten body',
      readme: '# New README\n', style: '.snow { color: blue; }',
      dependencies: { 'dlc:daoyuan.core': '^2.0.0' },
      assetPath: 'assets/replacement.webp', assetHash: secondAssetHash,
    })],
    ['removed content', withReviewContent(), withReviewContent({
      includeSecondEntry: false, readme: null, styleOrder: [],
    })],
    ['large changed entry', withReviewContent({ entryContent: 'a'.repeat(300_000) }),
      withReviewContent({ entryContent: 'b'.repeat(300_000) })],
    ['moved entry', withReviewContent(), withReviewContent({
      entryOrder: [secondEntryId, reviewTestIds.entryId],
    })],
  ] as const)('keeps %s counts identical to the expanded diff', (_label, baseline, current) => {
    const full = createReviewDiff({ baseline, current });
    expect(createReviewDiffMetadata({ baseline, current })).toEqual({
      isInitialRelease: full.isInitialRelease,
      baselinePackage: full.baselinePackage,
      currentPackage: full.currentPackage,
      summary: full.summary,
    });
  });
});

describe('Workshop deterministic review diff', () => {
  it('uses a null baseline for first release and presents complete additions', () => {
    const current = withReviewContent();

    const diff = createReviewDiff({ baseline: null, current });

    expect(diff.isInitialRelease).toBe(true);
    expect(diff.baselinePackage).toBeNull();
    expect(diff.entryChanges).toHaveLength(2);
    expect(diff.entryChanges.every(({ kind }) => kind === 'added')).toBe(true);
    expect(diff.assetChanges).toMatchObject([{ kind: 'added' }]);
    expect(diff.readmeChange).toMatchObject({ kind: 'added' });
    expect(diff.styleChanges).toMatchObject([{ kind: 'added' }]);
    expect(JSON.stringify(diff)).not.toContain('"_t"');
  });

  it('separates asset rename and content replacement and reports text changes', () => {
    const baseline = withReviewContent({
      conflicts: { 'mod:example.old': '^1.0.0' },
    });
    const current = withReviewContent({
      version: '1.1.0',
      summary: 'A changed summary.',
      readme: '# Snow\n\nNew line.\n',
      style: '.snow { color: blue; }\n',
      entryOrder: [secondEntryId, reviewTestIds.entryId],
      entryContent: 'Changed entry body.',
      assetPath: 'assets/winter/snow.webp',
      assetHash: secondAssetHash,
      assetLabel: 'Winter snow',
      dependencies: {
        'daoyuan.core': '^5.3.0',
        'mod:example.extra': '^1.0.0',
      },
      conflicts: { 'mod:example.blocked': '^2.0.0' },
    });
    const beforeBaseline = structuredClone(baseline);
    const beforeCurrent = structuredClone(current);

    const first = createReviewDiff({ baseline, current });
    const second = createReviewDiff({ baseline, current });

    expect(first).toEqual(second);
    expect(first.isInitialRelease).toBe(false);
    expect(first.packageChanges.map(({ pointer }) => pointer)).toEqual(
      [...first.packageChanges.map(({ pointer }) => pointer)].sort(),
    );
    expect(first.entryChanges).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'changed',
        entryId: reviewTestIds.entryId,
        fields: expect.arrayContaining([
          expect.objectContaining({ pointer: '/content/worldbook/content' }),
        ]),
      }),
      expect.objectContaining({ kind: 'changed', moved: true }),
    ]));
    expect(first.assetChanges).toEqual([expect.objectContaining({
      kind: 'changed',
      assetId: reviewTestIds.assetId,
      pathChange: {
        before: 'assets/snow.webp',
        after: 'assets/winter/snow.webp',
      },
      contentChange: {
        before: `sha256:${'d'.repeat(64)}`,
        after: `sha256:${secondAssetHash}`,
      },
      metadataChanges: [expect.objectContaining({ pointer: '/label' })],
    })]);
    expect(first.relationChanges).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'changed',
        relation: 'dependency',
        targetId: 'daoyuan.core',
      }),
      expect.objectContaining({
        kind: 'added',
        relation: 'dependency',
        targetId: 'mod:example.extra',
      }),
      expect.objectContaining({
        kind: 'added',
        relation: 'conflict',
        targetId: 'mod:example.blocked',
      }),
      expect.objectContaining({
        kind: 'removed',
        relation: 'conflict',
        targetId: 'mod:example.old',
      }),
    ]));
    expect(first.readmeChange?.parts.some(({ kind }) => kind === 'added')).toBe(true);
    expect(first.styleChanges[0]?.parts.some(({ kind }) => kind === 'removed')).toBe(true);
    expect(baseline).toEqual(beforeBaseline);
    expect(current).toEqual(beforeCurrent);
  });

  it('reports a tag-only change in the immutable package projection', () => {
    const baseline = withReviewContent({ tags: ['story'] });
    const current = withReviewContent({ tags: ['character', 'visual'] });

    const diff = createReviewDiff({ baseline, current });

    expect(diff.packageChanges).toEqual([
      expect.objectContaining({ pointer: '/tags' }),
    ]);
  });

  it('does not mislabel index shifts caused by deletion as moves', () => {
    const baseline = withReviewContent();
    const current = withReviewContent({ includeSecondEntry: false });

    const diff = createReviewDiff({ baseline, current });

    expect(diff.entryChanges).toEqual([
      expect.objectContaining({ kind: 'removed', entryId: secondEntryId }),
    ]);
  });

  it('supports empty README and a move-only empty stylesheet without fake text parts', () => {
    const base = withReviewContent({
      readme: null,
      style: '',
      styleOrder: ['assets/theme.css'],
    });
    const secondStyle = 'assets/empty.css';
    const baseline = submissionContentDataSchema.parse({
      ...base,
      styles: { ...base.styles, [secondStyle]: '' },
      ordering: { ...base.ordering, styleOrder: ['assets/theme.css', secondStyle] },
    });
    const current = submissionContentDataSchema.parse({
      ...baseline,
      readme: '',
      ordering: { ...baseline.ordering, styleOrder: [secondStyle, 'assets/theme.css'] },
    });

    const diff = createReviewDiff({ baseline, current });

    expect(diff.readmeChange).toMatchObject({ kind: 'added', parts: [] });
    expect(diff.styleChanges).toEqual(expect.arrayContaining([
      expect.objectContaining({ moved: true, parts: [] }),
    ]));
  });

  it('returns a zero summary for identical immutable versions', () => {
    const submission = withReviewContent();
    expect(createReviewDiff({ baseline: submission, current: submission }).summary).toEqual({
      packageFieldChanges: 0,
      relationChanges: 0,
      entryChanges: 0,
      assetChanges: 0,
      textFileChanges: 0,
    });
  });

  it('accepts an ownerless DLC in the shared queue detail model', () => {
    const source = withReviewContent();
    const content = submissionContentDataSchema.parse({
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
      content: submissionContentCodec.encode(content),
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
            { kind: 'component', id: 'daoyuan.core' },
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
