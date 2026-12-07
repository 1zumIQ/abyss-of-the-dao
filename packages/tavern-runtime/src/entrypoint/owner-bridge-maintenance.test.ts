import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it, vi } from 'vitest';

import { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { createOwnerHost, jsonResponse } from './__fixtures__/owner-host';

const prefix = 'DaoYuan Workshop · ';

/** A SillyTavern page with Tavern Helper, persisted settings and Worldbook files behind `fetch`. */
function tavernPage(input: Readonly<{
  charLore?: readonly unknown[];
  characters?: readonly unknown[];
  persistedCharacters?: Readonly<Record<string, unknown>>;
  worldbooks?: Record<string, unknown>;
  deleteWorldbook?: (name: string) => unknown;
  loadWorldInfo?: boolean;
  /** The Worldbook list this page loaded. SillyTavern deletes only a book it names and reloads it on request. */
  listedNames?: readonly string[];
  /** How many list reloads receive a response that predates the current files, as on TauriTavern. */
  staleListReloads?: number;
}>) {
  const host = createOwnerHost();
  if (input.loadWorldInfo === false) delete host.context.loadWorldInfo;
  const worldbooks = host.server.worldbooks;
  for (const [name, book] of Object.entries(input.worldbooks ?? {})) worldbooks.set(name, book);
  host.server.charLore = [...(input.charLore ?? [])];
  host.context.characters = input.characters ?? [];
  host.context.characterId = 0;
  host.page.characterId = 'alice.png';
  host.page.listedWorldbooks = [...(input.listedNames ?? worldbooks.keys())];
  host.hooks.respond = ({ pathname, body }) => {
    if (pathname !== '/api/characters/get') return undefined;
    const { avatar_url: avatar } = body as { avatar_url: string };
    const character = input.persistedCharacters?.[avatar];
    return character === undefined ? { ok: false, status: 404 } : jsonResponse(character);
  };
  let staleListReloads = input.staleListReloads ?? 0;
  const updateWorldInfoList = vi.fn(async () => {
    if (staleListReloads > 0) {
      staleListReloads -= 1;
      return;
    }
    host.page.listedWorldbooks = [...worldbooks.keys()];
  });
  if (input.listedNames !== undefined) host.hooks.reloadWorldbookList = updateWorldInfoList;
  const deleteWorldbook = vi.fn(async (name: string) => {
    if (!host.page.listedWorldbooks?.includes(name)) return false;
    const result = input.deleteWorldbook?.(name) ?? true;
    if (result === true) worldbooks.delete(name);
    return result;
  });
  if (input.worldbooks !== undefined || input.deleteWorldbook !== undefined) host.globals.deleteWorldbook = deleteWorldbook;
  const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule);
  return { bridge, host, deleteWorldbook, updateWorldInfoList, worldbooks };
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
    expect(page.host.requestPaths().filter((path) => path === '/api/settings/get')).toHaveLength(1);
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
    expect(page.host.requests.map(({ pathname, body }) => (
      pathname === '/api/characters/get'
        ? (body as { avatar_url: string }).avatar_url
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
    page.host.hooks.respond = ({ pathname }) => pathname === '/api/settings/get'
      ? { ok: false, status: 503 }
      : undefined;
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
    const cancellation = new Error('Inspection cancelled');
    page.host.hooks.respond = ({ pathname }) => {
      if (pathname !== '/api/characters/get') return undefined;
      controller.abort(cancellation);
      return jsonResponse({ data: {} });
    };
    await expect((page.bridge.describeWorkshopCharacterLinks as (input: unknown) => Promise<unknown>)(
      { characterIds: [], signal: controller.signal },
    )).rejects.toBe(cancellation);
    expect(page.host.requestPaths().filter((path) => path === '/api/characters/get')).toHaveLength(1);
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
      .rejects.toThrow(TypeError);
    await expect(remove(`${prefix}e`, requireCanonicalJson({ entries: {} }))).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
    });
    expect(page.deleteWorldbook).not.toHaveBeenCalled();

    await remove(`${prefix}e`, requireCanonicalJson(book));
    expect(page.deleteWorldbook).toHaveBeenCalledWith(`${prefix}e`);
    expect([...page.worldbooks.keys()]).toEqual(['Personal notes']);
  });

  it('preserves a book whose cached copy diverges before deletion', async () => {
    const name = `${prefix}e`;
    const book = { entries: { 1: { uid: 1, content: 'Persisted' } } };
    const page = tavernPage({ worldbooks: { [name]: book }, listedNames: [] });
    page.host.hooks.reloadWorldbookList = async () => {
      await page.updateWorldInfoList();
      page.host.worldInfoCache.set(name, { entries: { 1: { uid: 1, content: 'Local edit' } } });
    };
    const remove = page.bridge.deleteWorldbook as (name: string, expected: string) => Promise<void>;

    await expect(remove(name, JSON.stringify(book))).rejects.toMatchObject({
      conflict: 'cache-diverged',
      cacheConflict: { differences: [{ scope: 'entry', uid: 1, change: 'changed', field: 'content' }] },
    });
    expect(page.deleteWorldbook).not.toHaveBeenCalled();
    expect(page.worldbooks.get(name)).toEqual(book);
  });

  it('refuses deletion when the stored document was replaced by a string containing its JSON', async () => {
    const name = `${prefix}e`;
    const fingerprint = JSON.stringify({ entries: {} });
    const page = tavernPage({ worldbooks: { [name]: fingerprint } });
    const remove = page.bridge.deleteWorldbook as (name: string, expected: string) => Promise<void>;

    await expect(remove(name, fingerprint)).rejects.toMatchObject({ conflict: 'target-changed' });
    expect(page.worldbooks.get(name)).toBe(fingerprint);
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
    const page = tavernPage({ worldbooks: { [`${prefix}e`]: book } });
    const detach = page.bridge.detachWorkshopWorldbookBinding as (name: unknown, expected: unknown) => Promise<void>;

    await expect(detach(`${prefix}e`, requireCanonicalJson({ entries: {} }))).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
    });
    expect(page.host.requestPaths()).not.toContain('/api/worldinfo/edit');

    page.host.requests.length = 0;
    await detach(`${prefix}e`, requireCanonicalJson(book));
    // One pre-write read of the index and the book; the final inspection verifies the save.
    expect(page.host.requestPaths()).toEqual(['/api/settings/get', '/api/worldinfo/get', '/api/worldinfo/edit']);
    expect(page.worldbooks.get(`${prefix}e`)).toEqual({
      entries: { 1: ledger, 2: custom, 3: 'unusable item' },
      originalData: { kept: 1 },
    });
  });

  it('skips an unavailable cache only for deletion and still requires it for saves', async () => {
    const { bridge } = tavernPage({ loadWorldInfo: false });
    const { checkWorldbookCache } = bridge.applyWorldbookWrites as {
      checkWorldbookCache: (name: string, expected: string, options?: unknown) => Promise<void>;
    };
    const name = `${prefix}e`;
    const raw = JSON.stringify({ entries: {} });
    await expect(checkWorldbookCache(name, raw, { ifAvailable: true })).resolves.toBeUndefined();
    await expect(checkWorldbookCache(name, raw)).rejects.toMatchObject({ reason: 'host-capability-unavailable' });
    expect(bridge).not.toHaveProperty('detachWorkshopWorldbookBinding');
  });

  it('reports a deletion Helper did not perform', async () => {
    const book = { entries: {} as Record<string, unknown> };
    const page = tavernPage({ worldbooks: { [`${prefix}e`]: book }, deleteWorldbook: () => false });
    await expect((page.bridge.deleteWorldbook as (name: unknown, expected: unknown) => Promise<void>)(
      `${prefix}e`,
      requireCanonicalJson(book),
    )).rejects.toMatchObject({ reason: 'host-response-invalid' });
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
    expect(page.worldbooks.size).toBe(0);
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
    )).rejects.toMatchObject({ reason: 'host-response-invalid' });
    expect(page.updateWorldInfoList).toHaveBeenCalledTimes(2);
    expect(page.worldbooks.get(`${prefix}e`)).toEqual(book);
  });

  it('offers deletion only when Tavern Helper can delete', () => {
    expect(tavernPage({}).bridge).not.toHaveProperty('deleteWorldbook');
  });
});
