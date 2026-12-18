import { describe, expect, it } from 'vitest';

import type { WorkshopAuthoringDraftDiffTransport } from '@daoyuan/editor/authoring/domain';

import {
  RELEASE_CHANGE_CATEGORY_IDS,
  releaseChangeCategories,
  type ReleaseChangeCategoryId,
} from './release-changes';

type Diff = WorkshopAuthoringDraftDiffTransport['diff'];

const visible = (count: number, total = count) => ({
  totalCount: total,
  visibleCount: count,
  truncated: count < total,
});

function diff(overrides: Partial<Diff> = {}): Diff {
  return {
    isInitialRelease: false,
    baselinePackage: { id: 'mod:test', version: '1.1.0' },
    currentPackage: { id: 'mod:test', version: '1.2.0' },
    packageChanges: [
      { kind: 'changed', pointer: '/version', before: '1.1.0', after: '1.2.0' },
      { kind: 'changed', pointer: '/summary', before: 'Old', after: 'New summary' },
      { kind: 'added', pointer: '/tags/1', after: 'story' },
    ],
    relationChanges: [
      { kind: 'added', relation: 'dependency', targetId: 'mod:pool', beforeRange: null, afterRange: '^1.0.0' },
      { kind: 'changed', relation: 'conflict', targetId: 'mod:old', beforeRange: '*', afterRange: '<2.0.0' },
    ],
    entryChanges: [
      { kind: 'added', entryId: 'entry_a', afterType: 'worldbook', afterIndex: 0 },
      {
        kind: 'changed',
        entryId: 'entry_b',
        beforeType: 'character',
        afterType: 'character',
        beforeIndex: 1,
        afterIndex: 2,
        moved: true,
        fieldChangeCount: 2,
        fieldChanges: [],
        fieldChangesTruncated: true,
      },
    ],
    assetChanges: [
      { kind: 'added', assetId: 'asset_a', after: { assetId: 'asset_a', label: 'Cover', path: 'assets/cover.webp' } },
    ],
    readmeChange: {
      path: 'README.md',
      kind: 'changed',
      beforeIndex: 0,
      afterIndex: 0,
      moved: false,
      contentChanged: true,
      beforeLineCount: 3,
      afterLineCount: 5,
      addedLineCount: 2,
      removedLineCount: 0,
      beforeByteLength: 100,
      afterByteLength: 1234,
    },
    styleChanges: [],
    summary: {
      packageFieldChanges: 3,
      relationChanges: 2,
      entryChanges: 312,
      assetChanges: 1,
      textFileChanges: 1,
    },
    sections: {
      packageChanges: visible(3),
      relationChanges: visible(2),
      entryChanges: visible(2, 312),
      entryFieldChanges: visible(0, 2),
      valueChanges: visible(0),
      assetChanges: visible(1),
      styleChanges: visible(0),
    },
    ...overrides,
  } as unknown as Diff;
}

describe('releaseChangeCategories', () => {
  const categories = releaseChangeCategories(diff(), new Map([['entry_a', '北冥 · 内门规矩']]), 'en');
  const byId = (id: ReleaseChangeCategoryId) => categories[id];

  it('groups the diff into the five categories with their full totals', () => {
    expect(RELEASE_CHANGE_CATEGORY_IDS.map((id) => [id, categories[id].total])).toEqual([
      ['work', 3],
      ['relations', 2],
      ['entries', 312],
      ['images', 1],
      ['readme', 1],
    ]);
  });

  it('names work information fields and shows the version as a step', () => {
    expect(byId('work').rows.map((row) => [row.op, row.label, row.path, row.value])).toEqual([
      ['changed', 'Version', '/version', '1.1.0 → 1.2.0'],
      ['changed', 'Summary', '/summary', 'New summary'],
      ['added', 'Tags', '/tags/1', 'story'],
    ]);
  });

  it('labels relations by kind and target with their ranges', () => {
    expect(byId('relations').rows.map((row) => [row.label, row.path, row.value])).toEqual([
      ['Dependency · mod:pool', '/dependencies/mod:pool', '^1.0.0'],
      ['Conflict · mod:old', '/conflicts/mod:old', '* → <2.0.0'],
    ]);
  });

  it('names entries from the entry list and falls back to the entry ID', () => {
    expect(byId('entries').rows.map((row) => [row.label, row.value])).toEqual([
      ['北冥 · 内门规矩', 'Worldbook'],
      ['entry_b', 'Character · 2 fields changed · Moved'],
    ]);
  });

  it('lists images by label and README by its size', () => {
    expect(byId('images').rows[0]).toMatchObject({ label: 'Cover', path: '/assets/cover.webp', value: 'assets/cover.webp' });
    expect(byId('readme').rows[0]).toMatchObject({ label: 'README', path: '/README.md', value: '1,234 bytes' });
  });

  it('reads values as Review does: one line, with escapes and null visible', () => {
    const multiline = releaseChangeCategories(diff({
      packageChanges: [
        { kind: 'changed', pointer: '/summary', before: 'Old', after: 'Line one\nLine two' },
        { kind: 'removed', pointer: '/tags/0', before: null },
      ],
    }), new Map(), 'en');
    expect(multiline.work.rows.map((row) => row.value)).toEqual(['Line one\\nLine two', 'null']);
  });

  it('counts styles with images', () => {
    const withStyles = releaseChangeCategories(diff({
      summary: { packageFieldChanges: 3, relationChanges: 2, entryChanges: 312, assetChanges: 1, textFileChanges: 4 },
      sections: { ...diff().sections, styleChanges: visible(0, 3) },
    }), new Map(), 'en');
    expect(withStyles.images.total).toBe(4);
    expect(withStyles.readme.total).toBe(1);
  });
});
