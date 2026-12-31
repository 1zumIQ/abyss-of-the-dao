import { diff as referenceDiff } from 'jsondiffpatch';
import { describe, expect, it } from 'vitest';

import {
  materializedAuthoringDraftDataSchema,
  type MaterializedAuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import { projectReviewDiffDataTransport } from '@daoyuan/domain/content-diff';
import {
  projectValidationSnapshotToSubmissionContent,
  storedSubmissionContentDataSchema,
  type StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';
import {
  createValidValidationDraft,
  createValidValidationSnapshot,
  privateAssetSource,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';

import {
  createReviewDiff,
  createReviewDiffFromProjections,
  createReviewDiffMetadata,
  createReviewEntryDiff,
  createReviewPackageDiff,
} from './diff-engine';
import { projectSubmissionForReviewDiff, type ReviewDiffEntryProjectionV1 } from './diff-projection';

const secondEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac1';
const secondAssetHash = 'e'.repeat(64);

function withReviewContent(options: Readonly<{
  version?: string;
  summary?: string;
  tags?: MaterializedAuthoringDraftData['tags'];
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
}> = {}): StoredSubmissionContentData {
  const base = createValidValidationDraft();
  const firstEntry = base.entries[validationTestIds.entryId];
  if (firstEntry?.type !== 'worldbook' || firstEntry.operation !== 'add') throw new TypeError('Expected Worldbook fixture');
  const includeSecondEntry = options.includeSecondEntry ?? true;
  const secondEntry = {
    type: 'worldbook' as const,
    operation: 'add' as const,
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
  const draft = materializedAuthoringDraftDataSchema.parse({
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
      [validationTestIds.assetId]: {
        label: options.assetLabel ?? 'Snow',
        path: options.assetPath ?? 'assets/snow.webp',
        blobId: assetBlobId,
        source: {
          kind: 'draft_private',
          privateObjectId: validationTestIds.privateObjectId,
          blobId: assetBlobId,
        },
      },
    },
    entries: {
      [validationTestIds.entryId]: {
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
          ? [validationTestIds.entryId, secondEntryId]
          : [validationTestIds.entryId]
      ))],
      regexOrder: [],
      styleOrder,
      scriptOrder: [],
    },
  } satisfies MaterializedAuthoringDraftData);
  const projection = projectValidationSnapshotToSubmissionContent(
    createValidValidationSnapshot({
      draft,
      assetSources: {
        [validationTestIds.assetId]: privateAssetSource({ sha256: assetHash }),
      },
    }),
  );
  if (!projection.success) throw new TypeError('Expected valid submission projection');
  // Worldbook-only content is identical in its stored form.
  return storedSubmissionContentDataSchema.parse(projection.data);
}

describe('Workshop review diff projection', () => {
  it.each<[ReviewDiffEntryProjectionV1['content'], ReviewDiffEntryProjectionV1['content'], object]>([
    [{}, { _t: 'a' }, { kind: 'added', pointer: '/content/data/_t', after: 'a' }],
    [{ _t: 'a' }, {}, { kind: 'removed', pointer: '/content/data/_t', before: 'a' }],
    [{ _t: 'a' }, { _t: 'b' }, { kind: 'changed', pointer: '/content/data/_t', before: 'a', after: 'b' }],
    [{ _t: { value: 1 } }, { _t: { value: 2 } }, { kind: 'changed', pointer: '/content/data/_t/value', before: 1, after: 2 }],
    [{ _t: [1] }, { _t: [2] }, { kind: 'changed', pointer: '/content/data/_t', before: [1], after: [2] }],
  ])('retains authored _t changes in entry fields (%j to %j)', (before, after, field) => {
    const base = projectSubmissionForReviewDiff(withReviewContent());
    const entry = base.entries[0];
    const project = (data: ReviewDiffEntryProjectionV1['content']) => ({
      ...base, entries: [{ ...entry, type: 'script' as const, orderGroup: 'script' as const, content: { data } }],
    });
    const diff = createReviewDiffFromProjections({ baseline: project(before), current: project(after) });
    expect(diff.entryChanges).toMatchObject([{ entryId: entry.entryId, fields: [field] }]);
  });

  it('matches jsondiffpatch move identities across permutation ties, insertions and deletions', () => {
    const base = projectSubmissionForReviewDiff(withReviewContent());
    const project = (ids: number[]) => ({
      ...base, entries: ids.map((id, order) => ({
        ...base.entries[0], entryId: `entry_01890d57-02d8-7cc1-98a1-123456789ac${id}`, order,
      })),
    });
    function check(before: number[], after: number[]) {
      const baseline = project(before);
      const current = project(after);
      const ids = baseline.entries.map((entry) => entry.entryId);
      const delta = referenceDiff(ids, current.entries.map((entry) => entry.entryId));
      const expected = Object.entries(delta ?? {}).flatMap(([key, value]) =>
        key.startsWith('_') && Array.isArray(value) && value[2] === 3 ? [ids[Number(key.slice(1))]] : []);
      const changes = createReviewDiffFromProjections({ baseline, current }).entryChanges;
      expect(changes.flatMap((change) => change.kind === 'changed' && change.moved ? [change.entryId] : []).sort())
        .toEqual([...new Set(expected)].sort());
    }
    function permute(prefix: number[], rest: number[]) {
      if (rest.length === 0) {
        check([0, 1, 2, 3, 4], prefix);
        check([0, 1, 5, 3, 4], prefix);
      }
      for (const id of rest) permute([...prefix, id], rest.filter((other) => other !== id));
    }
    permute([], [0, 1, 2, 3, 4]);
    check([0, 1, 0, 3], [3, 0, 1, 0]);
  });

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
  it('shows script metadata and resource replacement as entry field changes without reading resources', () => {
    const scriptId = 'entry_01890d57-02d8-7cc1-98a1-123456789ad1';
    const source = (blob: string) => ({
      kind: 'draft_private' as const,
      privateObjectId: '01890d57-02d8-7cc1-98a1-123456789ae1',
      blobId: `sha256:${blob.repeat(64)}`,
      byteLength: 120,
    });
    const scriptReference = {
      type: 'script' as const, operation: 'add' as const, name: 'Round counter', enabled: false, source: source('a'),
    };
    const baseline = withReviewContent();
    baseline.entries[scriptId] = scriptReference;
    baseline.ordering.scriptOrder = [scriptId];
    const current = structuredClone(baseline);
    current.entries[scriptId] = { ...scriptReference, enabled: true, source: { ...source('b'), byteLength: 140 } };

    const diff = createReviewDiff({ baseline, current });
    expect(diff.entryChanges).toHaveLength(1);
    const [change] = diff.entryChanges;
    if (change?.kind !== 'changed') throw new TypeError('Expected a changed script entry');
    expect(change).toMatchObject({ entryId: scriptId, beforeType: 'script', afterType: 'script', moved: false });
    expect(change.fields).toEqual(expect.arrayContaining([
      { kind: 'changed', pointer: '/content/enabled', before: false, after: true },
      { kind: 'changed', pointer: '/content/resource/blobId', before: source('a').blobId, after: source('b').blobId },
      { kind: 'changed', pointer: '/content/resource/byteLength', before: 120, after: 140 },
    ]));
    expect(createReviewDiffMetadata({ baseline, current }).summary).toEqual(diff.summary);

    const transport = projectReviewDiffDataTransport(diff);
    expect(transport.entryChanges).toEqual([expect.objectContaining({
      entryId: scriptId, kind: 'changed', beforeType: 'script', afterType: 'script',
    })]);

    const orderOnly = structuredClone(baseline);
    const secondScriptId = 'entry_01890d57-02d8-7cc1-98a1-123456789ad2';
    orderOnly.entries[secondScriptId] = { ...scriptReference, name: 'Second' };
    orderOnly.ordering.scriptOrder = [scriptId, secondScriptId];
    const reordered = structuredClone(orderOnly);
    reordered.ordering.scriptOrder = [secondScriptId, scriptId];
    expect(createReviewDiff({ baseline: orderOnly, current: structuredClone(orderOnly) }).entryChanges).toEqual([]);
    const moves = createReviewDiff({ baseline: orderOnly, current: reordered }).entryChanges;
    expect(moves.length).toBeGreaterThan(0);
    for (const move of moves) {
      expect(move).toMatchObject({ kind: 'changed', beforeType: 'script', fields: [] });
    }
  });

  it('lists changed entries in package order, then removed ones in the order they had', () => {
    const base = projectSubmissionForReviewDiff(withReviewContent());
    const entry = (id: number, order: number, displayName: string) => ({
      ...base.entries[0]!, entryId: `entry_01890d57-02d8-7cc1-98a1-123456789ac${id}`, order, content: { displayName },
    });
    const baseline = { ...base, entries: [9, 5, 1].map((id, order) => entry(id, order, 'Before')) };
    const current = { ...base, entries: [7, 1].map((id, order) => entry(id, order, 'After')) };
    const diff = createReviewDiffFromProjections({ baseline, current });
    expect(diff.entryChanges.map(({ entryId, kind }) => [entryId.at(-1), kind]))
      .toEqual([['7', 'added'], ['1', 'changed'], ['9', 'removed'], ['5', 'removed']]);
  });

  it('gives one entry or the package fields the same changes the whole diff has', () => {
    const baseline = withReviewContent();
    const current = withReviewContent({ entryContent: 'New first line.', version: '1.1.0', tags: ['story'], includeSecondEntry: false });
    const diff = createReviewDiff({ baseline, current });
    expect(diff.entryChanges.map(({ kind }) => kind)).toEqual(['changed', 'removed']);
    for (const change of diff.entryChanges) {
      expect(createReviewEntryDiff({ baseline, current }, change.entryId)).toEqual(change);
    }
    expect(createReviewEntryDiff({ baseline, current: baseline }, validationTestIds.entryId)).toBeNull();
    expect(createReviewEntryDiff({ baseline, current }, 'entry_01890d57-02d8-7cc1-98a1-123456789fff')).toBeNull();
    expect(createReviewPackageDiff({ baseline, current })).toEqual(diff.packageChanges);
  });

  it('sorts identity collections without mutating the immutable submission', () => {
    const submission = withReviewContent();
    const before = structuredClone(submission);

    const projection = projectSubmissionForReviewDiff(submission);

    expect(projection.entries.map(({ entryId }) => entryId)).toEqual([
      validationTestIds.entryId,
      secondEntryId,
    ]);
    expect(projection.assets).toHaveLength(1);
    expect(submission).toEqual(before);
  });
});

describe('Workshop review diff of replacements', () => {
  const firstReplacementId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac2';
  const secondReplacementId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac9';
  const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' };
  const replacement = (value: string) => ({
    type: 'worldbook' as const,
    operation: 'replace' as const,
    target,
    patch: [{ op: 'replace' as const, path: '/worldbook/content', value }],
  });
  function withReplacements(replacements: Readonly<Record<string, ReturnType<typeof replacement>>>) {
    const content = withReviewContent();
    // Inserted against binary order, which the projection must not follow.
    for (const [entryId, entry] of Object.entries(replacements).reverse()) content.entries[entryId] = entry;
    return content;
  }

  it('ignores inheritance but detects a different patch for the same target', () => {
    const baseline = withReviewContent();
    const source = {
      kind: 'draft_private' as const, blobId: `sha256:${'1'.repeat(64)}`, byteLength: 120,
      privateObjectId: '01890d57-02d8-7cc1-98a1-123456789ac3',
    };
    const entry = {
      type: 'script' as const, operation: 'replace' as const, source,
      target: { packageId: 'daoyuan.core', entryId: 'daoyuan.script.snow' },
    };
    baseline.entries[firstReplacementId] = entry;
    const current = withReviewContent();
    current.entries[firstReplacementId] = {
      ...entry, source: { ...source, kind: 'inherited_release', releaseId: '01890d57-02d8-7cc1-98a1-123456789ac4' },
    };
    expect(createReviewDiff({ baseline, current }).entryChanges).toEqual([]);
    current.entries[firstReplacementId] = { ...entry, source: { ...source, blobId: `sha256:${'2'.repeat(64)}` } };
    expect(createReviewDiff({ baseline, current }).entryChanges).toMatchObject([
      { entryId: firstReplacementId, kind: 'changed', fields: [{ pointer: '/content/blobId' }] },
    ]);
  });

  it('projects replacements after the ordered additions, by binary entry ID', () => {
    const projection = projectSubmissionForReviewDiff(withReplacements({
      [firstReplacementId]: replacement('Thaw.'),
      [secondReplacementId]: replacement('Frost.'),
    }));

    expect(projection.entries.map(({ entryId, order }) => [entryId, order])).toEqual([
      [validationTestIds.entryId, 0],
      [secondEntryId, 1],
      [firstReplacementId, 2],
      [secondReplacementId, 3],
    ]);
    expect(projection.entries[2]).toEqual({
      entryId: firstReplacementId,
      type: 'worldbook',
      operation: 'replace',
      content: { target, patch: replacement('Thaw.').patch },
      orderGroup: 'worldbook',
      order: 2,
    });
    // An addition's projection keeps the shape review diffs recorded before operations.
    expect(projection.entries[0]).not.toHaveProperty('operation');
  });

  it('reports an edited patch as one change of its replacement\'s ordered operations', () => {
    const diff = createReviewDiff({
      baseline: withReplacements({ [firstReplacementId]: replacement('Thaw.') }),
      current: withReplacements({ [firstReplacementId]: replacement('Frost.') }),
    });

    expect(diff.entryChanges).toEqual([expect.objectContaining({
      kind: 'changed',
      entryId: firstReplacementId,
      moved: false,
      fields: [{
        kind: 'changed',
        pointer: '/content/patch',
        before: replacement('Thaw.').patch,
        after: replacement('Frost.').patch,
      }],
    })]);
  });

  it('reports a new replacement as an added entry without moving the additions', () => {
    const baseline = withReviewContent();
    const current = withReplacements({ [firstReplacementId]: replacement('Thaw.') });
    const diff = createReviewDiff({ baseline, current });

    expect(diff.entryChanges).toEqual([expect.objectContaining({ kind: 'added', entryId: firstReplacementId })]);
    expect(createReviewDiffMetadata({ baseline, current }).summary).toEqual(diff.summary);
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
      entryOrder: [secondEntryId, validationTestIds.entryId],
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
      entryOrder: [secondEntryId, validationTestIds.entryId],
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
        entryId: validationTestIds.entryId,
        fields: expect.arrayContaining([
          expect.objectContaining({ pointer: '/content/worldbook/content' }),
        ]),
      }),
      expect.objectContaining({ kind: 'changed', moved: true }),
    ]));
    expect(first.assetChanges).toEqual([expect.objectContaining({
      kind: 'changed',
      assetId: validationTestIds.assetId,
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
    const baseline = storedSubmissionContentDataSchema.parse({
      ...base,
      styles: { ...base.styles, [secondStyle]: '' },
      ordering: { ...base.ordering, styleOrder: ['assets/theme.css', secondStyle] },
    });
    const current = storedSubmissionContentDataSchema.parse({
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

  it('reports a stylesheet that changed order but kept its index', () => {
    const withStyles = (...styleOrder: string[]) => {
      const content = withReviewContent();
      content.styles = Object.fromEntries(styleOrder.map((path) => [path, '']));
      content.ordering.styleOrder = styleOrder;
      return content;
    };
    const diff = createReviewDiff({
      baseline: withStyles('assets/b.css', 'assets/a.css'),
      current: withStyles('assets/c.css', 'assets/a.css', 'assets/b.css'),
    });

    expect(projectReviewDiffDataTransport(diff).styleChanges).toMatchObject([
      { path: 'assets/a.css', kind: 'changed', beforeIndex: 1, afterIndex: 1, moved: true },
      { path: 'assets/c.css', kind: 'added' },
    ]);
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
});
