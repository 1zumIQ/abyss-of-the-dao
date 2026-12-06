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
      change: 'trims surrounding whitespace from a group name',
      stored: { group: ' Group ' },
      cached: { group: 'Group' },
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
  ])('reports a real edit that $change without masking it', ({ stored, cached, field }) => {
    const persisted = book({ 7: persistedWorldbookEntry({ uid: 7, ...stored }) });
    const working = book({ 7: persistedWorldbookEntry({ uid: 7, ...cached }) });
    expect(findWorldbookWorkingCopyDifferences(working, persisted)).toEqual({
      status: 'recorded',
      cachedEntryCount: 1,
      persistedEntryCount: 1,
      differences: [{ kind: 'entry-field-changed', uid: 7, field }],
      truncated: false,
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
      cachedEntryCount: 2,
      persistedEntryCount: 2,
      differences: [
        { kind: 'entry-persisted-only', uid: 2 },
        { kind: 'entry-cached-only', uid: 9 },
        { kind: 'entry-field-changed', uid: 1, field: 'content' },
      ],
      truncated: false,
    });
    // Tolerated editor differences (sticky: 0) and entry bodies never appear.
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('sticky');
    expect(serialized).not.toContain('secret body');
    expect(serialized).not.toContain('only in cache');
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
      cachedEntryCount: 1,
      persistedEntryCount: 1,
      differences: [
        { kind: 'book-field-cached-only', field: null },
        { kind: 'book-field-changed', field: 'extensions' },
        { kind: 'book-field-persisted-only', field: 'removedBookFlag' },
        { kind: 'entry-field-cached-only', uid: 1, field: null },
      ],
      truncated: false,
    });
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('secret');
    expect(serialized).not.toContain('book value');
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

  it('reports document-level uncomparable and shape-mismatch conflicts', () => {
    const cyclic: Record<string, unknown> = { entries: {} };
    cyclic.self = cyclic;
    expect(findWorldbookWorkingCopyDifferences(cyclic, book({}))).toEqual({
      status: 'recorded',
      differences: [{ kind: 'book-uncomparable' }],
      truncated: false,
    });
    expect(findWorldbookWorkingCopyDifferences(null, book({}))).toEqual({
      status: 'recorded',
      differences: [{ kind: 'book-shape-mismatch' }],
      truncated: false,
    });
    expect(findWorldbookWorkingCopyDifferences({ entries: [] }, book({}))).toEqual({
      status: 'recorded',
      differences: [{ kind: 'book-field-changed', field: 'entries' }],
      truncated: false,
    });
  });
});
