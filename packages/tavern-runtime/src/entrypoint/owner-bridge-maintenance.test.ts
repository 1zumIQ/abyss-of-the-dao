import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it, vi } from 'vitest';

import { createWorkshopTavernOwnerBridge } from './owner-bridge';

const prefix = 'DaoYuan Workshop · ';

/** A SillyTavern page with Tavern Helper, persisted settings and Worldbook files behind `fetch`. */
function tavernPage(input: Readonly<{
  charLore?: readonly unknown[];
  characters?: readonly unknown[];
  persistedCharacters?: Readonly<Record<string, unknown>>;
  worldbooks?: Record<string, unknown>;
  deleteWorldbook?: (name: string) => unknown;
  saveWorldInfo?: boolean;
  /** The Worldbook list this page loaded. SillyTavern deletes only a book it names and reloads it on request. */
  listedNames?: readonly string[];
  /** How many list reloads receive a response that predates the current files, as on TauriTavern. */
  staleListReloads?: number;
}>) {
  const worldbooks = { ...input.worldbooks };
  const listed = input.listedNames === undefined ? null : [...input.listedNames];
  let staleListReloads = input.staleListReloads ?? 0;
  const updateWorldInfoList = vi.fn(async () => {
    if (staleListReloads > 0) { staleListReloads -= 1; return; }
    listed?.splice(0, listed.length, ...Object.keys(worldbooks));
  });
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const loadWorldInfo = async (name: string) => worldbooks[name] ?? null;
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
    if (pathname === '/api/worldinfo/edit') {
      const { name, data } = JSON.parse(init?.body ?? '{}') as { name: string; data: unknown };
      worldbooks[name] = data;
      return { ok: true, json: async () => ({ ok: true }) };
    }
    if (pathname === '/api/characters/get') {
      const { avatar_url: avatar } = JSON.parse(init?.body ?? '{}') as { avatar_url: string };
      const character = input.persistedCharacters?.[avatar];
      return { ok: character !== undefined, status: character !== undefined ? 200 : 404, json: async () => character };
    }
    return { ok: false };
  });
  const deleteWorldbook = vi.fn(async (name: string) => {
    if (listed !== null && !listed.includes(name)) return false;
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
    eventSource: { emit: (event: string, ...args: unknown[]) => listeners.get(event)?.(...args) },
    loadWorldInfo,
    ...(input.saveWorldInfo === true ? { saveWorldInfo: vi.fn(), reloadWorldInfoEditor: vi.fn() } : {}),
    ...(listed === null ? {} : { updateWorldInfoList }),
  };
  const source = {
    document,
    fetch,
    eventOn: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, listener);
    }),
    eventRemoveListener: vi.fn((event: string) => {
      listeners.delete(event);
    }),
    setCurrentCharLorebooks: vi.fn(),
    getCurrentCharacterId: vi.fn(() => 'alice.png'),
    getCurrentCharacterName: vi.fn(() => 'Alice'),
    getWorldbookNames: vi.fn(() => listed ?? Object.keys(worldbooks)),
    getCharWorldbookNames: vi.fn(),
    getWorldbook: vi.fn(),
    ...(input.deleteWorldbook === undefined && input.worldbooks === undefined ? {} : { deleteWorldbook }),
    SillyTavern: { getContext: () => context },
  } as unknown as Window;
  return {
    bridge: createWorkshopTavernOwnerBridge(source, undefined, async () => ({ loadWorldInfo, worldInfoCache: new Map() })),
    fetch, deleteWorldbook, updateWorldInfoList, worldbooks,
  };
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

  it('shares a read scope\'s settings read between its index and the link description', async () => {
    const page = tavernPage({ charLore: [{ name: 'bob', extraBooks: [`${prefix}b`] }], worldbooks: {} });
    const scope = (page.bridge.createWorkshopReadScope as () => Record<string, (...args: unknown[]) => Promise<unknown>>)();
    await scope.getWorldbookNames!();
    await expect(scope.describeWorkshopCharacterLinks!({ characterIds: [] })).resolves.toMatchObject({
      cards: [{ characterKey: 'bob', worldbookNames: [`${prefix}b`] }],
    });
    expect(page.fetch.mock.calls.filter(([pathname]) => pathname === '/api/settings/get')).toHaveLength(1);
  });

  it('completes shallow card links with one read per incomplete card in the scope', async () => {
    const page = tavernPage({
      charLore: [{ name: 'bob', extraBooks: [`${prefix}extra`] }],
      characters: [
        { avatar: 'alice.png', name: 'Alice', shallow: true, data: { extensions: {} } },
        { avatar: 'bob.png', name: 'Bob' },
        { avatar: 'carol.png', name: 'Carol', data: { extensions: { world: `${prefix}c` } } },
        { avatar: 'bob.png', name: 'Bob' },
        { avatar: 'dave.png', name: 'Dave', shallow: true },
      ],
      persistedCharacters: {
        'alice.png': { data: { extensions: { world: `${prefix}a` } } },
        'bob.png': { data: { extensions: { world: `${prefix}b` } } },
        'dave.png': { data: {} },
      },
    });
    const scope = (page.bridge.createWorkshopReadScope as () => Record<string, (...args: unknown[]) => Promise<unknown>>)();
    await scope.getWorldbookNames!();
    await scope.captureWorkshopCharacterRegexes!();
    const expected = {
      cards: [
        { characterKey: 'bob', characterId: 'bob.png', displayName: 'Bob', worldbookNames: [`${prefix}extra`, `${prefix}b`] },
        { characterKey: 'alice', characterId: 'alice.png', displayName: 'Alice', worldbookNames: [`${prefix}a`] },
        { characterKey: 'carol', characterId: 'carol.png', displayName: 'Carol', worldbookNames: [`${prefix}c`] },
        { characterKey: 'dave', characterId: 'dave.png', displayName: 'Dave', worldbookNames: [] },
      ],
      complete: true,
    };
    await expect(scope.describeWorkshopCharacterLinks!({ characterIds: ['dave.png'] })).resolves.toEqual(expected);
    await expect(scope.describeWorkshopCharacterLinks!({ characterIds: ['dave.png'] })).resolves.toEqual(expected);
    expect(page.fetch.mock.calls.map(([pathname, init]) => (
      pathname === '/api/characters/get'
        ? (JSON.parse(init?.body ?? '{}') as { avatar_url: string }).avatar_url
        : pathname
    ))).toEqual(['/api/settings/get', 'alice.png', 'bob.png', 'dave.png']);
  });

  it('keeps known links when another incomplete card cannot be read or has malformed data', async () => {
    const page = tavernPage({
      charLore: [{ name: 'missing', extraBooks: [`${prefix}saved`] }],
      characters: [
        { avatar: 'missing.png', name: 'Missing', shallow: true },
        { avatar: 'malformed.png', name: 'Malformed', shallow: true },
        { avatar: 'bob.png', name: 'Bob', shallow: true },
      ],
      persistedCharacters: {
        'malformed.png': { data: { extensions: { world: 7 } } },
        'bob.png': { data: { extensions: { world: `${prefix}b` } } },
      },
    });
    await expect((page.bridge.describeWorkshopCharacterLinks as (input: unknown) => Promise<unknown>)(
      { characterIds: [] },
    )).resolves.toEqual({
      cards: [
        { characterKey: 'missing', characterId: 'missing.png', displayName: 'Missing', worldbookNames: [`${prefix}saved`] },
        { characterKey: 'bob', characterId: 'bob.png', displayName: 'Bob', worldbookNames: [`${prefix}b`] },
      ],
      complete: false,
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-http-error', providerStatus: 404 },
    });
  });

  it('keeps primary links when saved settings cannot be read', async () => {
    const page = tavernPage({
      characters: [{ avatar: 'bob.png', name: 'Bob', data: { extensions: { world: `${prefix}b` } } }],
    });
    const fetch = page.fetch.getMockImplementation()!;
    page.fetch.mockImplementation(async (pathname, init) => pathname === '/api/settings/get'
      ? { ok: false, status: 503, json: async () => null }
      : fetch(pathname, init));
    await expect((page.bridge.describeWorkshopCharacterLinks as (input: unknown) => Promise<unknown>)(
      { characterIds: [] },
    )).resolves.toMatchObject({
      complete: false,
      cards: [{ characterId: 'bob.png', worldbookNames: [`${prefix}b`] }],
      diagnostic: { reason: 'host-http-error', providerStatus: 503 },
    });
  });

  it('stops reading incomplete cards when the inspection is cancelled', async () => {
    const page = tavernPage({
      characters: [
        { avatar: 'alice.png', name: 'Alice', shallow: true },
        { avatar: 'bob.png', name: 'Bob', shallow: true },
      ],
      persistedCharacters: { 'alice.png': { data: {} }, 'bob.png': { data: {} } },
    });
    const controller = new AbortController();
    const fetch = page.fetch.getMockImplementation()!;
    page.fetch.mockImplementation(async (pathname, init) => {
      const response = await fetch(pathname, init);
      if (pathname === '/api/characters/get') controller.abort(new Error('Inspection cancelled'));
      return response;
    });
    await expect((page.bridge.describeWorkshopCharacterLinks as (input: unknown) => Promise<unknown>)(
      { characterIds: [], signal: controller.signal },
    )).rejects.toThrow('Inspection cancelled');
    expect(page.fetch.mock.calls.filter(([pathname]) => pathname === '/api/characters/get')).toHaveLength(1);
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
    for (const { character, reason } of [
      { character: { avatar: 'frank.png', name: 'Frank', shallow: true, data: { extensions: {} } }, reason: 'host-http-error' },
      { character: { avatar: 'frank.png', name: 'Frank' }, reason: 'host-http-error' },
      { character: { avatar: 'frank.png', name: 'Frank', data: { extensions: { world: 7 } } }, reason: 'character-response-invalid' },
    ]) {
      await expect(describe(tavernPage({ characters: [...characters, character] })))
        .resolves.toMatchObject({ complete: false, diagnostic: { reason } });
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

  it('detaches by removing only the Binding entry from the stored raw book', async () => {
    const binding = { uid: 0, comment: 'DaoYuan Workshop · Character Binding', extra: { daoyuanWorkshop: 'binding' } };
    const ledger = { uid: 1, comment: 'DaoYuan Workshop · Installation Ledger', extra: { daoyuanWorkshop: 'ledger' } };
    const custom = {
      uid: 2,
      comment: 'Edited entry',
      characterFilter: { names: ['Bob'], isExclude: false },
      addMemo: true,
      extra: { otherExtension: { kept: true } },
    };
    const book = { entries: { 0: binding, 1: ledger, 2: custom, 3: 'unusable item' }, originalData: { kept: 1 } };
    const page = tavernPage({ worldbooks: { [`${prefix}e`]: book }, saveWorldInfo: true });
    const detach = page.bridge.detachWorkshopWorldbookBinding as (name: unknown, expected: unknown) => Promise<void>;

    await expect(detach(`${prefix}e`, requireCanonicalJson({ entries: {} }))).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
    });
    expect(page.fetch.mock.calls.some(([path]) => path === '/api/worldinfo/edit')).toBe(false);

    page.fetch.mockClear();
    await detach(`${prefix}e`, requireCanonicalJson(book));
    // One pre-write read of the index and the book; the final inspection verifies the save.
    expect(page.fetch.mock.calls.map(([pathname]) => pathname)).toEqual(['/api/settings/get', '/api/worldinfo/get', '/api/worldinfo/edit']);
    expect(page.worldbooks[`${prefix}e`]).toEqual({
      entries: { 1: ledger, 2: custom, 3: 'unusable item' },
      originalData: { kept: 1 },
    });
  });

  it('offers detach only when SillyTavern can save Worldbooks', () => {
    expect(tavernPage({}).bridge).not.toHaveProperty('detachWorkshopWorldbookBinding');
  });

  it('reports a deletion Helper did not perform', async () => {
    const book = { entries: {} as Record<string, unknown> };
    const page = tavernPage({ worldbooks: { [`${prefix}e`]: book }, deleteWorldbook: () => false });
    await expect((page.bridge.deleteWorldbook as (name: unknown, expected: unknown) => Promise<void>)(
      `${prefix}e`,
      requireCanonicalJson(book),
    )).rejects.toThrow('deletion was not confirmed');
  });

  it.each([
    ['its list never loaded', 0, 1],
    ['the first list reload predates', 1, 2],
  ])('deletes a persisted book that %s', async (_label, staleListReloads, reloads) => {
    const book = { entries: {} as Record<string, unknown> };
    const page = tavernPage({ worldbooks: { [`${prefix}e`]: book }, listedNames: [], staleListReloads });

    await (page.bridge.deleteWorldbook as (name: unknown, expected: unknown) => Promise<void>)(
      `${prefix}e`,
      requireCanonicalJson(book),
    );

    expect(page.updateWorldInfoList).toHaveBeenCalledTimes(reloads);
    expect(page.worldbooks).toEqual({});
  });

  it('does not reload the list for a book it already names', async () => {
    const book = { entries: {} as Record<string, unknown> };
    const page = tavernPage({ worldbooks: { [`${prefix}e`]: book }, listedNames: [`${prefix}e`] });

    await (page.bridge.deleteWorldbook as (name: unknown, expected: unknown) => Promise<void>)(
      `${prefix}e`,
      requireCanonicalJson(book),
    );

    expect(page.updateWorldInfoList).not.toHaveBeenCalled();
  });

  it('reports a deletion the host still refuses after two list reloads', async () => {
    const book = { entries: {} as Record<string, unknown> };
    const page = tavernPage({ worldbooks: { [`${prefix}e`]: book }, listedNames: [], staleListReloads: 5 });

    await expect((page.bridge.deleteWorldbook as (name: unknown, expected: unknown) => Promise<void>)(
      `${prefix}e`,
      requireCanonicalJson(book),
    )).rejects.toThrow('deletion was not confirmed');
    expect(page.updateWorldInfoList).toHaveBeenCalledTimes(2);
    expect(page.worldbooks).toHaveProperty([`${prefix}e`]);
  });

  it('offers deletion only when Tavern Helper can delete', () => {
    expect(tavernPage({}).bridge).not.toHaveProperty('deleteWorldbook');
  });
});
