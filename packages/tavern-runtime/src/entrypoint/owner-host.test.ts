import { WORKSHOP_TAVERN_CACHE_CONFLICT_DIFFERENCE_LIMIT } from '@daoyuan/domain/tavern';
import { describe, expect, it } from 'vitest';

import { persistedWorldbookEntry } from './__fixtures__/worldbook-entry';
import { findWorldbookWorkingCopyDifferences, samePersistedHostValue } from './owner-host';

/**
 * The script writer's last check compares SillyTavern's loaded card with the
 * stored card in this form, so it pins exactly which in-memory values count
 * as equal to their stored JSON.
 */
describe('host values as SillyTavern stores them', () => {
  const sparse: unknown[] = [];
  sparse[0] = 1;
  sparse[2] = 3;
  const cyclic: Record<string, unknown> = { value: 1 };
  cyclic.self = cyclic;

  it.each([
    ['negative zero', { value: -0 }, { value: 0 }],
    ['an infinite number', { value: [Number.POSITIVE_INFINITY] }, { value: [null] }],
    ['a Date', { value: new Date(0) }, { value: '1970-01-01T00:00:00.000Z' }],
    ['a nested sparse array', { value: [sparse] }, { value: [[1, null, 3]] }],
    ['an undefined member', { kept: 1, value: undefined }, { kept: 1 }],
    ['a function member and element', { kept: 1, run: () => 1, list: [() => 1] }, { kept: 1, list: [null] }],
    ['a primitive wrapper', { value: Object(2) as unknown }, { value: 2 }],
    ['a toJSON given its key', { value: { toJSON: (key: string) => key } }, { value: 'value' }],
  ])('equates %s with its stored JSON', (_case, loaded, stored) => {
    expect(samePersistedHostValue(loaded, stored)).toBe(true);
  });

  it.each([
    ['a different value', { value: 1 }, { value: 2 }],
    ['a stored member the loaded value lacks', { kept: 1 }, { kept: 1, value: null }],
    ['a value JSON cannot hold', { value: 1n }, { value: 1 }],
    ['a cyclic value', cyclic, { value: 1, self: { value: 1 } }],
    ['nothing JSON can hold', undefined, undefined],
    ['an array and an object', [1], { 0: 1 }],
  ])('tells apart %s', (_case, loaded, stored) => {
    expect(samePersistedHostValue(loaded, stored)).toBe(false);
  });
});

describe('Worldbook working-copy comparison and conflict localization', () => {
  const book = (entries: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ ...extra, entries });

  it.each([
    {
      change: 'reorders generation triggers to option order',
      stored: { triggers: ['swipe', 'normal'] },
      cached: { triggers: ['normal', 'swipe'] },
    },
    {
      change: 'initializes absent triggers to an empty list',
      stored: { triggers: undefined },
      cached: { triggers: [] },
    },
    {
      change: 'strips line breaks and trims the group input',
      stored: { group: ' Blue\rTeam\n West\r\n ' },
      cached: { group: 'BlueTeam West' },
    },
    { change: 'backfills a missing group weight', stored: { groupWeight: undefined }, cached: { groupWeight: 100 } },
    { change: 'clamps a null group weight', stored: { groupWeight: null }, cached: { groupWeight: 1 } },
    { change: 'displays zero recursion delay as off', stored: { delayUntilRecursion: 0 }, cached: { delayUntilRecursion: false } },
    {
      change: 'initializes a missing character filter',
      stored: {},
      cached: { characterFilter: { isExclude: false, names: [], tags: [] } },
    },
    {
      change: 'clamps a group weight above 10000 to 10000',
      stored: { groupWeight: 10_001 },
      cached: { groupWeight: 10_000 },
    },
    {
      change: 'clamps a group weight below 1 to 1',
      stored: { groupWeight: 0 },
      cached: { groupWeight: 1 },
    },
    {
      change: 'writes zero timed effects, hidden toggles and drops empty inclusive filters',
      stored: {
        sticky: null, cooldown: null, delay: null, position: 0, role: 0,
        selective: false, addMemo: false, useProbability: false,
        characterFilter: { isExclude: false, names: [], tags: [] },
      },
      cached: {
        sticky: 0, cooldown: 0, delay: 0, position: 0, role: null,
        selective: true, addMemo: true, useProbability: true,
        characterFilter: undefined,
      },
    },
  ])('admits a cached entry when the native editor $change', ({ stored, cached }) => {
    const persisted = book({ 1: persistedWorldbookEntry({ uid: 1, ...stored }) });
    const working = book({ 1: persistedWorldbookEntry({ uid: 1, ...cached }) });
    expect(findWorldbookWorkingCopyDifferences(working, persisted)).toBeNull();
  });

  it.each([
    {
      change: 'drops a generation trigger',
      stored: { triggers: ['swipe', 'normal'] },
      cached: { triggers: ['normal'] },
      field: 'triggers',
    },
    {
      change: 'adds a generation trigger',
      stored: { triggers: ['swipe', 'normal'] },
      cached: { triggers: ['normal', 'swipe', 'quiet'] },
      field: 'triggers',
    },
    {
      change: 'drops an unrecognized trigger',
      stored: { triggers: ['custom'] },
      cached: { triggers: [] },
      field: 'triggers',
    },
    {
      change: 'changes a group name beyond whitespace',
      stored: { group: ' Group ' },
      cached: { group: 'Other' },
      field: 'group',
    },
    {
      change: 'sets a missing group weight to the minimum', stored: { groupWeight: undefined }, cached: { groupWeight: 1 },
      field: 'groupWeight', presence: 'cached-only',
    },
    { change: 'sets a null group weight to the default', stored: { groupWeight: null }, cached: { groupWeight: 100 }, field: 'groupWeight' },
    { change: 'disables a recursion level', stored: { delayUntilRecursion: 2 }, cached: { delayUntilRecursion: false }, field: 'delayUntilRecursion' },
    { change: 'turns off an enabled recursion delay', stored: { delayUntilRecursion: true }, cached: { delayUntilRecursion: false }, field: 'delayUntilRecursion' },
    {
      change: 'modifies vendor data in an empty filter',
      stored: { characterFilter: { isExclude: false, names: [], tags: [], vendor: 1 } },
      cached: { characterFilter: { isExclude: false, names: [], tags: [], vendor: 2 } },
      field: 'characterFilter',
    },
    {
      change: 'adds vendor data with an otherwise default filter',
      stored: {},
      cached: { characterFilter: { isExclude: false, names: [], tags: [], vendor: 1 } },
      field: 'characterFilter', presence: 'cached-only',
    },
    {
      change: 'changes an in-range group weight',
      stored: { groupWeight: 100 },
      cached: { groupWeight: 10_000 },
      field: 'groupWeight',
    },
    {
      change: 'changes an out-of-range group weight to a non-clamped value',
      stored: { groupWeight: 10_001 },
      cached: { groupWeight: 5_000 },
      field: 'groupWeight',
    },
  ])('reports a real edit that $change without masking it', ({ stored, cached, field, presence }) => {
    const persisted = book({ 7: persistedWorldbookEntry({ uid: 7, ...stored }) });
    const working = book({ 7: persistedWorldbookEntry({ uid: 7, ...cached }) });
    expect(findWorldbookWorkingCopyDifferences(working, persisted)).toEqual({
      status: 'recorded',
      entryCounts: { cached: 1, expected: 1 },
      differences: [{ scope: 'entry', change: presence ?? 'changed', uid: 7, field }],
      truncated: false,
    });
  });

  describe('imported originalData', () => {
    const stored = {
      entries: { 7: { uid: 7, group: ' a ', characterFilter: { names: [], tags: [], isExclude: false } } },
      originalData: {
        name: 'Imported',
        entries: [
          { uid: 9, content: 'Other' },
          { uid: 7, character_filter: { names: [], tags: [], isExclude: false }, vendor: 1 },
          { uid: 7, extensions: { group: 'duplicate' } },
        ],
      },
    };
    const cached = {
      entries: { 7: { uid: 7, group: 'a' } },
      originalData: {
        name: 'Imported',
        entries: [
          { uid: 9, content: 'Other' },
          { uid: 7, extensions: { group: 'a' }, vendor: 1 },
          { uid: 7, extensions: { group: 'duplicate' } },
        ],
      },
    };

    it('admits a native mirror and a removed inclusive filter on the first matching UID', () => {
      expect(findWorldbookWorkingCopyDifferences(cached, stored)).toBeNull();
    });

    it.each([
      ['unrelated metadata', { ...cached.originalData, name: 'Edited' }],
      ['a mirrored value that differs from the native field', {
        ...cached.originalData, entries: cached.originalData.entries.map((e, i) => i === 1 ? { ...e, extensions: { group: 'b' } } : e),
      }],
      ['a later duplicate UID', {
        ...cached.originalData, entries: cached.originalData.entries.map((e, i) => i === 2 ? { ...e, extensions: { group: 'a' } } : e),
      }],
      ['another imported entry', {
        ...cached.originalData, entries: cached.originalData.entries.map((e, i) => i === 0 ? { ...e, content: 'Edited' } : e),
      }],
    ])('retains an originalData conflict for %s', (_label, originalData) => {
      expect(findWorldbookWorkingCopyDifferences({ ...cached, originalData }, stored)?.differences)
        .toEqual([{ scope: 'book', change: 'changed', field: 'originalData' }]);
    });

    it('requires a native field change before accepting its mirror', () => {
      expect(findWorldbookWorkingCopyDifferences(cached, { ...stored, entries: cached.entries })?.differences)
        .toEqual([{ scope: 'book', change: 'changed', field: 'originalData' }]);
    });
  });

  it('locates one-sided entries by UID and side, prioritized before per-field diffs', () => {
    const persisted = book({
      1: persistedWorldbookEntry({ uid: 1, content: 'persisted secret body' }),
      2: persistedWorldbookEntry({ uid: 2, content: 'only on disk' }),
    });
    const working = book({
      1: persistedWorldbookEntry({ uid: 1, content: 'cached secret body', sticky: 0 }),
      9: persistedWorldbookEntry({ uid: 9, content: 'only in cache' }),
    });
    const result = findWorldbookWorkingCopyDifferences(working, persisted);
    expect(result).toEqual({
      status: 'recorded',
      entryCounts: { cached: 2, expected: 2 },
      differences: [
        { scope: 'entry', change: 'expected-only', uid: 2 },
        { scope: 'entry', change: 'cached-only', uid: 9 },
        { scope: 'entry', change: 'changed', uid: 1, field: 'content' },
      ],
      truncated: false,
    });
  });

  it('identifies book-level differences and masks non-identifier keys', () => {
    const persisted = book(
      { 1: persistedWorldbookEntry({ uid: 1 }) },
      { extensions: { keep: 1 }, removedBookFlag: true },
    );
    const working = book(
      { 1: { ...persistedWorldbookEntry({ uid: 1 }), 'private key with spaces': 'secret value' } },
      { extensions: { keep: 2 }, 'book secret key!': 'book value' },
    );
    const result = findWorldbookWorkingCopyDifferences(working, persisted);
    expect(result).toEqual({
      status: 'recorded',
      entryCounts: { cached: 1, expected: 1 },
      differences: [
        { scope: 'book', change: 'cached-only', field: null },
        { scope: 'book', change: 'changed', field: 'extensions' },
        { scope: 'book', change: 'expected-only', field: 'removedBookFlag' },
        { scope: 'entry', change: 'cached-only', uid: 1, field: null },
      ],
      truncated: false,
    });
  });

  it('bounds differences at the item limit and sets truncated when more exist', () => {
    const persistedEntries: Record<string, unknown> = {};
    const workingEntries: Record<string, unknown> = {};
    for (let uid = 0; uid < WORKSHOP_TAVERN_CACHE_CONFLICT_DIFFERENCE_LIMIT + 3; uid += 1) {
      persistedEntries[uid] = persistedWorldbookEntry({ uid, content: `old-${uid}` });
      workingEntries[uid] = persistedWorldbookEntry({ uid, content: `new-${uid}` });
    }
    const result = findWorldbookWorkingCopyDifferences(book(workingEntries), book(persistedEntries));
    expect(result).not.toBeNull();
    expect(result!.differences).toHaveLength(WORKSHOP_TAVERN_CACHE_CONFLICT_DIFFERENCE_LIMIT);
    expect(result!.truncated).toBe(true);
  });

  it.each([
    [undefined, book({}), { scope: 'book', change: 'shape-mismatch' }],
    [{ toJSON: () => undefined }, book({}), { scope: 'book', change: 'shape-mismatch' }],
    [null, book({}), { scope: 'book', change: 'shape-mismatch' }],
    [{}, {}, { scope: 'book', change: 'shape-mismatch' }],
    [{ entries: null }, { entries: null }, { scope: 'book', change: 'shape-mismatch' }],
    [{ entries: [] }, book({}), { scope: 'book', change: 'changed', field: 'entries' }],
    [book({}), {}, { scope: 'book', change: 'cached-only', field: 'entries' }],
    [{}, book({}), { scope: 'book', change: 'expected-only', field: 'entries' }],
  ])('reports the observable difference for malformed documents (%j, %j)', (cached, persisted, difference) => {
    expect(findWorldbookWorkingCopyDifferences(cached, persisted)).toEqual({
      status: 'recorded', differences: [difference], truncated: false,
    });
  });

  it('reports a cyclic document as uncomparable', () => {
    const cyclic: Record<string, unknown> = { entries: {} };
    cyclic.self = cyclic;
    expect(findWorldbookWorkingCopyDifferences(cyclic, book({}))?.differences)
      .toEqual([{ scope: 'book', change: 'uncomparable' }]);
  });
});
