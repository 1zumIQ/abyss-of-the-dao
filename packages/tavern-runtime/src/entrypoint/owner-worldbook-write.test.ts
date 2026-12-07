import { describe, expect, it } from 'vitest';

import { projectedWorldbookEntry } from './__fixtures__/worldbook-entry';
import { materializeManagedWorldbookRaw } from './owner-host';

describe('native managed Worldbook writes', () => {
  it('accepts the original owner ABI with omitted implicit prompt settings', () => {
    // 37c78bf1c introduced the original entry shape. The four-argument owner call at
    // e9cd36018 still omitted implicit prompt fields, including for grouped entries.
    const { uid, name, enabled, strategy, position, content, probability, recursion, effect } = projectedWorldbookEntry();
    const original = { uid, name, enabled, strategy, position, content, probability, recursion, effect };
    const grouped = { ...original, uid: 2, group: 'party', groupOverride: true, groupWeight: 3, useGroupScoring: false };
    expect(materializeManagedWorldbookRaw([original, grouped], null).entries).toMatchObject({
      '1': { group: '', groupOverride: false, groupWeight: 100, useGroupScoring: null, triggers: [], ignoreBudget: false },
      '2': { group: 'party', groupOverride: true, groupWeight: 3, useGroupScoring: false, matchWholeWords: null, outletName: '' },
    });
  });

  it('writes Helper strategies, positions, prompt controls and host defaults in SillyTavern form', () => {
    const target = {
      ...projectedWorldbookEntry({ group: 'party', ignoreBudget: true, triggers: ['continue'] }),
      strategy: { type: 'vectorized', keys: ['/elf/i'], keys_secondary: { logic: 'not_any', keys: ['alone'] }, scan_depth: 0 },
      position: { type: 'outlet', role: 'assistant', depth: 0, order: -5 },
      recursion: { prevent_incoming: true, prevent_outgoing: false, delay_until: 1 },
      effect: { sticky: 2, cooldown: null, delay: 3 },
    };
    expect(materializeManagedWorldbookRaw([target], null)).toMatchObject({
      entries: { '1': {
        uid: 1, displayIndex: 0, comment: 'Persisted entry', content: 'Persisted content', disable: false,
        constant: false, selective: true, vectorized: true, selectiveLogic: 2,
        key: ['/elf/i'], keysecondary: ['alone'], scanDepth: 0,
        position: 7, role: 2, depth: 0, order: -5, useProbability: true,
        excludeRecursion: true, preventRecursion: false, delayUntilRecursion: 1,
        sticky: 2, cooldown: null, delay: 3,
        group: 'party', ignoreBudget: true, triggers: ['continue'],
        addMemo: true, characterFilter: { isExclude: false, names: [], tags: [] },
      } },
    });
  });

  it.each([
    ['constant', false], ['vectorized', true],
  ])('writes the native selective switch for %s entries with no secondary keywords', (type, selective) => {
    const target = {
      ...projectedWorldbookEntry(),
      strategy: { type, keys: ['red'], keys_secondary: { logic: 'and_any', keys: [] }, scan_depth: 'same_as_global' },
    };
    expect(materializeManagedWorldbookRaw([target], null).entries).toMatchObject({ 1: { selective, keysecondary: [] } });
  });

  it('replaces the membership and Workshop metadata while retaining stored fields of surviving UIDs', () => {
    const book = { originalData: { entries: [{ id: 8, content: 'removed' }] }, extensions: { vendor: true }, entries: {
      '3': { uid: 7, displayIndex: 0, comment: 'old', addMemo: false, vendor: 'keep',
        extra: { vendor: 1, daoyuanWorkshopEntry: 'old entry', daoyuanWorkshop: 'old ledger', daoyuanWorkshopComponentSelection: 'old selection' } },
      removed: { uid: 8, displayIndex: 1, extra: { daoyuanWorkshop: 'removed binding' } },
    } };
    const ledger = { schemaVersion: 2, data: { revision: 3 } };
    const written = materializeManagedWorldbookRaw([
      projectedWorldbookEntry({ uid: 3 }),
      { ...projectedWorldbookEntry({ uid: 7, comment: 'updated' }), extra: { daoyuanWorkshop: ledger } },
    ], JSON.stringify(book));
    expect(written.entries).toEqual({
      '3': expect.objectContaining({ uid: 3, displayIndex: 0, addMemo: true }),
      '7': expect.objectContaining({
        uid: 7, displayIndex: 1, comment: 'updated', addMemo: false, vendor: 'keep',
        extra: { vendor: 1, daoyuanWorkshop: ledger },
      }),
    });
    expect(written.extensions).toEqual({ vendor: true });
    expect(written).not.toHaveProperty('originalData');
  });
});
