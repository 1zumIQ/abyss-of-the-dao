import { describe, expect, it } from 'vitest';
import { parseTavernJsonImport } from '@daoyuan/editor/domain/tavern-json-import';

import {
  tavernImportCandidateKeys,
  tavernImportCandidateName,
  tavernImportReviewRows,
  tavernImportRowCounts,
} from './entry-import-review';

const options = { mode: 'append' as const, existingEntries: [] };

describe('tavernImportReviewRows', () => {
  it('gives each worldbook entry its own conversion notes, in file order', () => {
    const preview = parseTavernJsonImport(JSON.stringify({
      name: 'Exported book',
      entries: {
        3: { uid: 3, key: ['北冥'], comment: 'North', content: 'Snow', useGroupScoring: false, extra: true },
        4: { uid: 4, key: [], comment: 'Pavilion', content: 'Records', useGroupScoring: false },
      },
    }), options);

    const rows = tavernImportReviewRows(preview);

    expect(rows.map(({ path, status }) => [path, status])).toEqual([
      ['/entries/3', 'converted'],
      ['/entries/4', 'ready'],
      ['', 'converted'],
    ]);
    expect(rows[0]!.issues.map(({ path }) => path)).toEqual(['/entries/3/extra']);
    expect(rows[2]!.candidate).toBeNull();
    expect(tavernImportCandidateName(rows[0]!.candidate!)).toBe('North');
    expect(tavernImportCandidateKeys(rows[0]!.candidate!)).toEqual(['北冥']);
    expect(tavernImportRowCounts(rows)).toEqual({ ready: 1, converted: 2, 'not-imported': 0 });
  });

  it('keys regex batch items by index', () => {
    const preview = parseTavernJsonImport(JSON.stringify([
      { id: '123e4567-e89b-42d3-a456-426614174001', scriptName: 'First', findRegex: 'a', placement: [2] },
      { id: '123e4567-e89b-42d3-a456-426614174002', scriptName: 'Second', findRegex: 'b', placement: [2], extra: 1 },
    ]), options);

    const rows = tavernImportReviewRows(preview);

    expect(rows.map(({ path, status }) => [path, status])).toEqual([['/0', 'ready'], ['/1', 'converted']]);
    expect(tavernImportCandidateName(rows[1]!.candidate!)).toBe('Second');
    expect(tavernImportCandidateKeys(rows[1]!.candidate!)).toEqual([]);
  });

  it('marks the source objects with errors as not imported when nothing can import', () => {
    const preview = parseTavernJsonImport(JSON.stringify({
      entries: {
        1: { uid: 1, comment: 'Fine', content: 'ok', useGroupScoring: false },
        2: { uid: 2, comment: 7, content: 'bad' },
      },
    }), options);

    const rows = tavernImportReviewRows(preview);

    expect(preview.canImport).toBe(false);
    expect(rows).toEqual([expect.objectContaining({ path: '/entries/2', candidate: null, status: 'not-imported' })]);
  });

  it('gives an issue to the entry whose pointer prefixes its path by whole segments', () => {
    const preview = parseTavernJsonImport(JSON.stringify({
      entries: {
        1: { uid: 1, comment: 'One', content: 'a', useGroupScoring: false },
        10: { uid: 10, comment: 'Ten', content: 'b', useGroupScoring: false, extra: true },
      },
    }), options);

    const rows = tavernImportReviewRows(preview);

    expect(rows.map(({ path, status }) => [path, status])).toEqual([
      ['/entries/1', 'ready'],
      ['/entries/10', 'converted'],
    ]);
  });

  it('attaches every issue of a single regex to its one row', () => {
    const preview = parseTavernJsonImport(JSON.stringify({
      id: '123e4567-e89b-42d3-a456-426614174001', scriptName: 'Only', findRegex: 'a', placement: [2], extra: 1,
    }), options);

    expect(tavernImportReviewRows(preview)).toEqual([
      expect.objectContaining({ path: '', status: 'converted', candidate: expect.objectContaining({ type: 'regex' }) }),
    ]);
  });
});
