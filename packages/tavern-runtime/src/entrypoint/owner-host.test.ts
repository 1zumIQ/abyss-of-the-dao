import { WORKSHOP_TAVERN_CACHE_CONFLICT_DIFFERENCE_LIMIT } from '@daoyuan/domain/tavern';
import { describe, expect, it, vi } from 'vitest';

import { persistedWorldbookEntry } from './__fixtures__/worldbook-entry';
import {
  compareWorldbookWorkingCopy, parsedWorldbookBaseline, samePersistedHostValue, withoutHostAssignedRegexIds,
  worldbookHistoryJson,
} from './owner-host';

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
    ['reordered members', { b: 2, a: 1 }, { a: 1, b: 2 }],
    ['a callable with a serializer', { value: Object.assign(() => 0, { toJSON: () => 1 }) }, { value: 1 }],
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

describe('host-assigned character Regex IDs', () => {
  const uuid = 'a8c9b12f-bcb7-42cc-921f-3611c005f13a';

  it('restores each empty stored ID representation while retaining edits to other fields', () => {
    const stored = [{}, { id: undefined }, { id: '' }, { id: null }];
    const current = stored.map(() => ({ id: uuid, replaceString: 'local edit' }));
    expect(withoutHostAssignedRegexIds(current, stored)).toStrictEqual([
      { replaceString: 'local edit' }, { replaceString: 'local edit' },
      { id: '', replaceString: 'local edit' }, { id: null, replaceString: 'local edit' },
    ]);
  });

  it('keeps explicit ID edits visible to the comparison', () => {
    const current = [{ id: null }, { id: '' }, {}, { id: 'local-id' }, { id: uuid }];
    const stored = [{}, {}, { id: null }, { id: '' }, { id: 'existing' }];
    expect(withoutHostAssignedRegexIds(current, stored)).toStrictEqual(current);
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
    { change: 'enables an absent probability switch at 100%', stored: { useProbability: undefined, probability: 100 }, cached: { useProbability: true, probability: 100 } },
    { change: 'backfills a missing addMemo flag while collapsed', stored: { addMemo: undefined }, cached: { addMemo: false } },
    {
      change: 'initializes a missing character filter',
      stored: {},
      cached: { characterFilter: { isExclude: false, names: [], tags: [] } },
    },
    {
      change: 'backfills a null character filter before the drawer opens',
      stored: { characterFilter: null }, cached: { characterFilter: { isExclude: false, names: [], tags: [] } },
    },
    { change: 'deletes a null character filter when the drawer opens', stored: { characterFilter: null }, cached: {} },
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
    expect(compareWorldbookWorkingCopy(working, persisted)).toBeNull();
  });

  it.each([
    [false, 17, true], [undefined, 17, true], [false, 0, true], [false, null, true], [true, 17, false],
  ])('reports a probability switch edit from %s at %s to %s', (stored, probability, cached) => {
    const persisted = book({ 1: { uid: 1, useProbability: stored, probability } });
    const working = book({ 1: { uid: 1, useProbability: cached, probability } });
    expect(compareWorldbookWorkingCopy(working, persisted)?.differences)
      .toMatchObject([{ scope: 'entry', uid: 1, field: 'useProbability' }]);
  });

  it.each([
    [false, true, false], [undefined, true, false],
    [false, true, true], [undefined, true, true], [1, true, true],
    [true, false, true],
  ])('reports a secondary-key switch edit from %s to %s (vectorized=%s)', (stored, cached, vectorized) => {
    const entry = { uid: 1, constant: false, vectorized, keysecondary: ['blue'] };
    const persisted = book({ 1: { ...entry, selective: stored } });
    const working = book({ 1: { ...entry, selective: cached } });
    expect(compareWorldbookWorkingCopy(working, persisted)?.differences)
      .toMatchObject([{ scope: 'entry', uid: 1, field: 'selective' }]);
  });

  it.each([
    { selective: false, keysecondary: [] },
    {},
    { constant: true, selective: false, keysecondary: ['blue'] },
  ])('admits selective initialization when no secondary-key filter becomes active for %j', (fields) => {
    const entry = { uid: 1, ...fields };
    expect(compareWorldbookWorkingCopy(book({ 1: { ...entry, selective: true } }), book({ 1: entry }))).toBeNull();
  });

  it.each([
    [0, false], [false, 0], [undefined, 0], [undefined, false], [null, 0], [null, false],
  ])('admits a disabled recursion delay stored as %s and cached as %s', (stored, cached) => {
    const persisted = book({ 1: { uid: 1, delayUntilRecursion: stored } });
    const working = book({ 1: { uid: 1, delayUntilRecursion: cached } });
    expect(compareWorldbookWorkingCopy(working, persisted)).toBeNull();
  });

  it.each([
    [1, 2], [2, true], [2, 3], [0, 1], [false, true], [1, 0], [false, undefined], [0, null],
  ])('reports an edited recursion delay stored as %s and cached as %s', (stored, cached) => {
    const persisted = book({ 1: { uid: 1, delayUntilRecursion: stored } });
    const working = book({ 1: { uid: 1, delayUntilRecursion: cached } });
    expect(compareWorldbookWorkingCopy(working, persisted)?.differences)
      .toMatchObject([{ scope: 'entry', uid: 1, field: 'delayUntilRecursion' }]);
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
    { change: 'renames an outlet', stored: { outletName: 'east\nwest' }, cached: { outletName: 'east' }, field: 'outletName' },
    { change: 'trims an outlet', stored: { outletName: ' east ' }, cached: { outletName: 'east' }, field: 'outletName' },
    { change: 'renames an automation ID', stored: { automationId: 'on\nopen' }, cached: { automationId: 'onclose' }, field: 'automationId' },
    { change: 'trims an automation ID', stored: { automationId: ' onopen ' }, cached: { automationId: 'onopen' }, field: 'automationId' },
    {
      change: 'sets a missing group weight to the minimum', stored: { groupWeight: undefined }, cached: { groupWeight: 1 },
      field: 'groupWeight', presence: 'cached-only',
    },
    { change: 'sets a null group weight to the default', stored: { groupWeight: null }, cached: { groupWeight: 100 }, field: 'groupWeight' },
    { change: 'disables a recursion level', stored: { delayUntilRecursion: 2 }, cached: { delayUntilRecursion: false }, field: 'delayUntilRecursion' },
    { change: 'turns off an enabled recursion delay', stored: { delayUntilRecursion: true }, cached: { delayUntilRecursion: false }, field: 'delayUntilRecursion' },
    { change: 'turns off a stored addMemo flag', stored: { addMemo: true }, cached: { addMemo: false }, field: 'addMemo' },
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
    expect(compareWorldbookWorkingCopy(working, persisted)).toEqual({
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
      expect(compareWorldbookWorkingCopy(cached, stored)).toBeNull();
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
      expect(compareWorldbookWorkingCopy({ ...cached, originalData }, stored)?.differences)
        .toEqual([{ scope: 'book', change: 'changed', field: 'originalData' }]);
    });

    it('mirrors an already-empty group only on the first matching UID', () => {
      const imported = (originals: unknown[]) => book({ 7: { uid: 7, group: '' } }, { originalData: { entries: originals } });
      const duplicate = { uid: 7, vendor: 1 };
      const persisted = imported([{ uid: 7, extensions: { group: 'imported' } }, duplicate]);
      const first = { uid: 7, extensions: { group: '' } };
      expect(compareWorldbookWorkingCopy(imported([first, duplicate]), persisted)).toBeNull();
      expect(compareWorldbookWorkingCopy(imported([first, { ...duplicate, vendor: 2 }]), persisted)?.differences)
        .toEqual([{ scope: 'book', change: 'changed', field: 'originalData' }]);
    });

    it('rejects a timed effect edited together with its imported mirror', () => {
      const imported = (sticky: number) => book({ 7: { uid: 7, sticky } }, { originalData: { entries: [{ uid: 7, extensions: { sticky } }] } });
      expect(compareWorldbookWorkingCopy(imported(4), imported(3))?.differences).toEqual([
        { scope: 'book', change: 'changed', field: 'originalData' },
        { scope: 'entry', uid: 7, field: 'sticky', change: 'changed' },
      ]);
    });

    it('admits the drawer mirrors for a deleted null filter and a disabled recursion delay', () => {
      const persisted = book({ 7: { uid: 7, characterFilter: null } }, { originalData: { entries: [{ uid: 7, character_filter: null }] } });
      const working = book({ 7: { uid: 7, delayUntilRecursion: false } }, { originalData: { entries: [{ uid: 7, extensions: { delay_until_recursion: false } }] } });
      expect(compareWorldbookWorkingCopy(working, persisted)).toBeNull();
    });

    it('admits the selective mirror on an entry already filtering secondary keys', () => {
      const entries = { 7: { uid: 7, selective: true, vectorized: true, keysecondary: ['blue'] } };
      const stored = book(entries, { originalData: { entries: [{ uid: 7 }] } });
      const cached = book(entries, { originalData: { entries: [{ uid: 7, selective: true }] } });
      expect(compareWorldbookWorkingCopy(cached, stored)).toBeNull();
    });

    it.each([
      [' east\r\nwest ', 'on\nopen', ' eastwest ', 'onopen'],
      [null, undefined, '', ''],
      [undefined, null, '', ''],
      ['outlet', 'automation', 'outlet', 'automation'],
    ])('admits the single-line drawer values and mirrors for outlet %j and automation ID %j', (outlet, id, outletName, automationId) => {
      const persisted = book({ 7: { uid: 7, outletName: outlet, automationId: id } }, { originalData: { entries: [{ uid: 7 }] } });
      const working = book({ 7: { uid: 7, outletName, automationId } }, {
        originalData: { entries: [{ uid: 7, extensions: { outlet_name: outletName, automation_id: automationId } }] },
      });
      expect(compareWorldbookWorkingCopy(working, persisted)).toBeNull();
    });

    it.each([[1, true], [true, 1]])('admits recursion level one stored as %s and mirrored as %s', (stored, cached) => {
      const imported = (delay: number | boolean) => book({ 7: { uid: 7, delayUntilRecursion: delay } }, {
        originalData: { entries: [{ uid: 7, extensions: { delay_until_recursion: delay } }] },
      });
      expect(compareWorldbookWorkingCopy(imported(cached), imported(stored))).toBeNull();
    });

    it('admits drawer mirrors for unchanged exclusion filter, recursion level and groupOverride', () => {
      const filter = { isExclude: true, names: [], tags: [] };
      const entry = { uid: 7, characterFilter: filter, delayUntilRecursion: 2, groupOverride: false };
      const persisted = book({ 7: entry }, { originalData: { entries: [{ uid: 7 }] } });
      const working = book(
        { 7: entry },
        { originalData: { entries: [{ uid: 7, character_filter: filter, extensions: { delay_until_recursion: 2, group_override: false } }] } },
      );
      expect(compareWorldbookWorkingCopy(working, persisted)).toBeNull();
    });

    it('requires option order for imported trigger mirrors while rejecting non-select order', () => {
      const persisted = book(
        { 7: { uid: 7, triggers: ['swipe', 'normal'] } },
        { originalData: { entries: [{ uid: 7, extensions: { triggers: ['quiet'] } }] } },
      );
      const nativeEditor = book(
        { 7: { uid: 7, triggers: ['normal', 'swipe'] } },
        { originalData: { entries: [{ uid: 7, extensions: { triggers: ['normal', 'swipe'] } }] } },
      );
      const nonSelectMirror = book(
        { 7: { uid: 7, triggers: ['swipe', 'normal'] } },
        { originalData: { entries: [{ uid: 7, extensions: { triggers: ['swipe', 'normal'] } }] } },
      );
      expect(compareWorldbookWorkingCopy(nativeEditor, persisted)).toBeNull();
      expect(compareWorldbookWorkingCopy(nonSelectMirror, persisted)?.differences)
        .toEqual([{ scope: 'book', change: 'changed', field: 'originalData' }]);
    });

    it('reconciles position, extensions.position and extensions.role together and rejects partial edits', () => {
      const persisted = book(
        { 7: { uid: 7, position: 0, role: null } },
        { originalData: { entries: [{ uid: 7, position: 'after_char', extensions: { position: 1, role: null } }] } },
      );
      const atomicHandler = book(
        { 7: { uid: 7, position: 0, role: null } },
        { originalData: { entries: [{ uid: 7, position: 'before_char', extensions: { position: 0, role: null } }] } },
      );
      const partialMirror = book(
        { 7: { uid: 7, position: 0, role: null } },
        { originalData: { entries: [{ uid: 7, position: 'before_char', extensions: { position: 1, role: null } }] } },
      );
      expect(compareWorldbookWorkingCopy(atomicHandler, persisted)).toBeNull();
      expect(compareWorldbookWorkingCopy(partialMirror, persisted)?.differences)
        .toEqual([{ scope: 'book', change: 'changed', field: 'originalData' }]);
    });

    it.each([
      {
        label: 'CRLF in a textarea content mirror',
        entry: { uid: 7, content: 'line1\r\nline2' },
        mirror: { content: 'line1\r\nline2' },
      },
      {
        label: 'out-of-range probability mirror',
        entry: { uid: 7, probability: 150 },
        mirror: { extensions: { probability: 150 } },
      },
      { label: 'multiline outlet mirror', entry: { uid: 7, outletName: 'a\r\nb' }, mirror: { extensions: { outlet_name: 'a\r\nb' } } },
      { label: 'multiline automation mirror', entry: { uid: 7, automationId: 'on\nopen' }, mirror: { extensions: { automation_id: 'on\nopen' } } },
    ])('rejects an imported mirror value the native control cannot emit ($label)', ({ entry, mirror }) => {
      const persisted = book({ 7: entry }, { originalData: { entries: [{ uid: 7 }] } });
      const working = book({ 7: entry }, { originalData: { entries: [{ uid: 7, ...mirror }] } });
      expect(compareWorldbookWorkingCopy(working, persisted)?.differences)
        .toEqual([{ scope: 'book', change: 'changed', field: 'originalData' }]);
    });

    it.each([
      {
        field: 'characterFilter', value: { isExclude: false, names: [], tags: [] },
        mirror: { character_filter: { isExclude: false, names: [], tags: [] } },
      },
      { field: 'delayUntilRecursion', value: 0, mirror: { extensions: { delay_until_recursion: 0 } } },
    ])('rejects an independent imported edit matching the native $field backfill', ({ field, value, mirror }) => {
      const persisted = book({ 7: { uid: 7 } }, { originalData: { entries: [{ uid: 7 }] } });
      const working = book({ 7: { uid: 7, [field]: value } }, { originalData: { entries: [{ uid: 7, ...mirror }] } });
      expect(compareWorldbookWorkingCopy(working, persisted)?.differences)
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
    const result = compareWorldbookWorkingCopy(working, persisted);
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
    const result = compareWorldbookWorkingCopy(working, persisted);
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

  it('keeps the durable baseline on a tie past the evidence limit, reading the live cache once', () => {
    const entries = Object.fromEntries(Array.from({ length: 11 }, (_, uid) => [uid, { uid }]));
    const cached = book(entries);
    let reads = 0;
    const working = { toJSON: () => ++reads === 1 ? cached : book({}) };
    const result = compareWorldbookWorkingCopy(working, book({}), () => ({
      replaced: JSON.stringify(book({})), written: JSON.stringify(book({})),
    }));
    expect(result).toMatchObject({ truncated: true, entryCounts: { cached: 11, expected: 0 } });
    expect(result?.baseline).toBeUndefined();
    expect(result?.differences).toHaveLength(WORKSHOP_TAVERN_CACHE_CONFLICT_DIFFERENCE_LIMIT);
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
    expect(compareWorldbookWorkingCopy(cached, persisted)).toEqual({
      status: 'recorded', differences: [difference], truncated: false,
    });
  });

  describe('a parsed durable baseline', () => {
    const durable = {
      hostOnly: { revision: 1 },
      entries: { 1: persistedWorldbookEntry({ uid: 1, content: 'Stored' }) } as Record<string, Record<string, unknown>>,
    };
    const json = JSON.stringify(durable);
    /** Counts the parses of `text` while `run` compares. */
    const parsesOf = <T>(text: string, run: () => T) => {
      const parse = vi.spyOn(JSON, 'parse');
      try {
        const result = run();
        return { result, parses: parse.mock.calls.filter(([raw]) => raw === text).length };
      } finally {
        parse.mockRestore();
      }
    };

    it.each([[{}], [{ entries: [] }], [{ entries: null }], [[]], [null]])('is refused for a book shaped %j', (parsed) => {
      expect(parsedWorldbookBaseline(JSON.stringify(parsed), parsed)).toBeNull();
    });

    it('admits a byte-identical cache without parsing it, which plain JSON still needs', () => {
      const baseline = parsedWorldbookBaseline(json, JSON.parse(json));
      expect(parsesOf(json, () => compareWorldbookWorkingCopy(structuredClone(durable), baseline)))
        .toEqual({ result: null, parses: 0 });
      expect(parsesOf(json, () => compareWorldbookWorkingCopy(structuredClone(durable), json)))
        .toEqual({ result: null, parses: 1 });
    });

    it('trusts only a baseline it made, not a raw book with the same keys', () => {
      const forged = { json: '{"entries":{}}', book: { entries: {} } };
      expect(compareWorldbookWorkingCopy({ entries: {} }, forged)?.differences)
        .toEqual([{ scope: 'book', change: 'cached-only', field: 'entries' }]);
    });

    it('compares reordered keys and a real edit with the baseline book', () => {
      const baseline = parsedWorldbookBaseline(json, JSON.parse(json));
      const { entries, hostOnly } = structuredClone(durable);
      expect(compareWorldbookWorkingCopy({ entries, hostOnly }, baseline)).toBeNull();
      entries[1] = { ...entries[1], content: 'Edited' };
      expect(compareWorldbookWorkingCopy({ hostOnly, entries }, baseline)?.differences)
        .toEqual([{ scope: 'entry', change: 'changed', uid: 1, field: 'content' }]);
    });

    it('applies originalData mirrors to private copies and reuses the untouched book for history', () => {
      const stored = book({ 7: { uid: 7, group: ' a ' } }, {
        originalData: { entries: [{ uid: 7, extensions: { group: 'imported', vendor: 1 } }] },
      });
      const storedJson = JSON.stringify(stored);
      const parsed = JSON.parse(storedJson) as typeof stored;
      const baseline = parsedWorldbookBaseline(storedJson, parsed);
      const mirrored = book({ 7: { uid: 7, group: 'a' } }, {
        originalData: { entries: [{ uid: 7, extensions: { group: 'a', vendor: 1 } }] },
      });
      expect(compareWorldbookWorkingCopy(mirrored, baseline)).toBeNull();
      expect(parsed).toEqual(stored);

      // A late read of the revision this page replaced, with one more local edit.
      const replaced = book({ 7: { uid: 7, group: 'before' } });
      const history = { replaced: worldbookHistoryJson(replaced, String), written: worldbookHistoryJson(stored, String) };
      const late = { ...mirrored, entries: { 7: { uid: 7, group: 'before', vendor: 2 } } };
      for (const persisted of [baseline, storedJson]) {
        const { result, parses } = parsesOf(storedJson, () => compareWorldbookWorkingCopy(late, persisted, () => history));
        expect(result).toMatchObject({ baseline: 'superseded' });
        expect(parses).toBe(persisted === storedJson ? 1 : 0);
      }
      expect(parsed).toEqual(stored);
    });
  });

  it('reports a cyclic document as uncomparable', () => {
    const cyclic: Record<string, unknown> = { entries: {} };
    cyclic.self = cyclic;
    expect(compareWorldbookWorkingCopy(cyclic, book({}))?.differences)
      .toEqual([{ scope: 'book', change: 'uncomparable' }]);
  });
});
