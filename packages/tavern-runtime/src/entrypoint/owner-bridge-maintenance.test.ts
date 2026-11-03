import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it, vi } from 'vitest';

import { createWorkshopTavernOwnerBridge } from './owner-bridge';

const prefix = 'DaoYuan Workshop · ';

/** A SillyTavern page with Tavern Helper, persisted settings and Worldbook files behind `fetch`. */
function tavernPage(input: Readonly<{
  charLore?: readonly unknown[];
  characters?: readonly unknown[];
  worldbooks?: Record<string, unknown>;
  deleteWorldbook?: (name: string) => unknown;
}>) {
  const worldbooks = { ...input.worldbooks };
  const fetch = vi.fn(async (pathname: string, init?: Readonly<{ body?: string }>) => {
    if (pathname === '/api/settings/get') {
      return {
        ok: true,
        json: async () => ({
          settings: JSON.stringify({ world_info_settings: { world_info: { charLore: input.charLore ?? [] } } }),
          world_names: Object.keys(worldbooks),
        }),
      };
    }
    if (pathname === '/api/worldinfo/get') {
      const { name } = JSON.parse(init?.body ?? '{}') as { name: string };
      return { ok: true, json: async () => worldbooks[name] ?? { entries: {} } };
    }
    return { ok: false };
  });
  const deleteWorldbook = vi.fn(async (name: string) => {
    const result = input.deleteWorldbook?.(name) ?? true;
    if (result === true) delete worldbooks[name];
    return result;
  });
  const context = {
    characters: input.characters ?? [],
    characterId: 0,
    getRequestHeaders: () => ({}),
    getPresetManager: () => null,
    getOneCharacter: vi.fn(async () => undefined),
    selectCharacterById: vi.fn(async () => undefined),
    reloadCurrentChat: vi.fn(async () => undefined),
    saveSettingsDebounced: vi.fn(),
  };
  const source = {
    document,
    fetch,
    eventOn: vi.fn(),
    eventRemoveListener: vi.fn(),
    setCurrentCharLorebooks: vi.fn(),
    getCurrentCharacterId: vi.fn(() => 'alice.png'),
    getCurrentCharacterName: vi.fn(() => 'Alice'),
    getWorldbookNames: vi.fn(() => Object.keys(worldbooks)),
    getCharWorldbookNames: vi.fn(),
    getWorldbook: vi.fn(),
    createOrReplaceWorldbook: vi.fn(),
    ...(input.deleteWorldbook === undefined && input.worldbooks === undefined ? {} : { deleteWorldbook }),
    SillyTavern: { getContext: () => context },
  } as unknown as Window;
  return { bridge: createWorkshopTavernOwnerBridge(source), fetch, deleteWorldbook, worldbooks };
}

describe('Workshop owner bridge installation maintenance', () => {
  it('describes every card\'s saved Workshop links and the requested cards', async () => {
    const { bridge } = tavernPage({
      charLore: [
        { name: 'bob', extraBooks: [`${prefix}b`, 'Personal notes', `${prefix}b`] },
        { name: 'bob', extraBooks: [`${prefix}ignored duplicate`] },
        { name: 'gone', extraBooks: [`${prefix}g`] },
        { name: 'alice', extraBooks: ['Personal notes'] },
        'malformed',
      ],
      characters: [
        { avatar: 'alice.png', name: 'Alice', data: { extensions: { world: 'Alice lore' } } },
        { avatar: 'bob.png', name: 'Bob', data: { extensions: {} } },
        { avatar: 'carol.png', name: 'Carol', data: {} },
      ],
    });
    const describe = bridge.describeWorkshopCharacterLinks as (input: unknown) => Promise<unknown>;
    await expect(describe({ characterIds: ['carol.png', 'bob.png', 'dave.png'] })).resolves.toEqual({
      cards: [
        { characterKey: 'bob', characterId: 'bob.png', displayName: 'Bob', worldbookNames: [`${prefix}b`] },
        { characterKey: 'gone', characterId: null, displayName: null, worldbookNames: [`${prefix}g`] },
        { characterKey: 'carol', characterId: 'carol.png', displayName: 'Carol', worldbookNames: [] },
        { characterKey: 'dave', characterId: null, displayName: null, worldbookNames: [] },
      ],
      complete: true,
    });
    await expect(describe({ characterIds: 'bob.png' })).rejects.toThrow();
  });

  it('includes primary Workshop links and stays incomplete while a card\'s primary link is unknown', async () => {
    const characters = [
      { avatar: 'alice.png', name: 'Alice', data: { extensions: { world: `${prefix}a` } } },
      { avatar: 'erin.png', name: 'Erin', data: { extensions: { world: `${prefix}b` } } },
    ];
    const describe = (page: ReturnType<typeof tavernPage>) => (
      page.bridge.describeWorkshopCharacterLinks as (input: unknown) => Promise<unknown>
    )({ characterIds: [] });

    await expect(describe(tavernPage({
      charLore: [{ name: 'erin', extraBooks: [`${prefix}c`] }],
      characters,
    }))).resolves.toEqual({
      cards: [
        { characterKey: 'erin', characterId: 'erin.png', displayName: 'Erin', worldbookNames: [`${prefix}c`, `${prefix}b`] },
        { characterKey: 'alice', characterId: 'alice.png', displayName: 'Alice', worldbookNames: [`${prefix}a`] },
      ],
      complete: true,
    });
    for (const unknownPrimary of [
      { avatar: 'frank.png', name: 'Frank', shallow: true, data: { extensions: {} } },
      { avatar: 'frank.png', name: 'Frank' },
      { avatar: 'frank.png', name: 'Frank', data: { extensions: { world: 7 } } },
    ]) {
      await expect(describe(tavernPage({ characters: [...characters, unknownPrimary] })))
        .resolves.toMatchObject({ complete: false });
    }
  });

  it('deletes an unchanged Workshop book and confirms it left the persisted index', async () => {
    const book = { entries: { 0: { uid: 0, comment: 'DaoYuan Workshop · Installation Ledger' } } };
    const page = tavernPage({ worldbooks: { [`${prefix}e`]: book, 'Personal notes': { entries: {} } } });
    const remove = page.bridge.deleteWorldbook as (name: unknown, expected: unknown) => Promise<void>;

    await expect(remove('Personal notes', requireCanonicalJson({ entries: {} })))
      .rejects.toThrow('Workshop Worldbook name is invalid');
    await expect(remove(`${prefix}e`, requireCanonicalJson({ entries: {} }))).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
    });
    expect(page.deleteWorldbook).not.toHaveBeenCalled();

    await remove(`${prefix}e`, requireCanonicalJson(book));
    expect(page.deleteWorldbook).toHaveBeenCalledWith(`${prefix}e`);
    expect(Object.keys(page.worldbooks)).toEqual(['Personal notes']);
  });

  it('reports a deletion Helper did not perform', async () => {
    const book = { entries: {} as Record<string, unknown> };
    const page = tavernPage({ worldbooks: { [`${prefix}e`]: book }, deleteWorldbook: () => false });
    await expect((page.bridge.deleteWorldbook as (name: unknown, expected: unknown) => Promise<void>)(
      `${prefix}e`,
      requireCanonicalJson(book),
    )).rejects.toThrow('deletion was not confirmed');
  });

  it('offers deletion only when Tavern Helper can delete', () => {
    expect(tavernPage({}).bridge).not.toHaveProperty('deleteWorldbook');
  });
});
