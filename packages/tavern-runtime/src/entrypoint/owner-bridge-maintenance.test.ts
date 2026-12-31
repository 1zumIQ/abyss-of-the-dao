import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import { cardBuiltinRegexes } from '@daoyuan/content/workshop-identity';
import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it, vi } from 'vitest';

import { createSillyTavernWorkshopAdapter } from '../adapters';
import { NATIVE_WORLDBOOK_SAVE_DELAY_MS } from '../host-operations/__fixtures__/silly-tavern-world-info';
import { HOST_READ_TIMEOUT_MS } from '../host-operations/errors';
import { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { createOwnerHost, jsonResponse } from './__fixtures__/owner-host';
import { createWorkshopTavernControlEntry } from '../domain';
import { runPromise } from '@daoyuan/effect-kit/run';

const prefix = 'DaoYuan Workshop · ';

type ResetExtensions = {
  regex_scripts: Record<string, unknown>[];
  tavern_helper: { scripts: Record<string, unknown>[] };
};

const marker = '[MOD][One][1.0.0][mod:pub.one#0123456789abcdef][entry_one]';
const recordedScriptId = '123e4567-e89b-42d3-a456-426614174001';

/** A Workshop book whose Ledger records `recordedScriptId`. */
function recordedScriptBook() {
  const { extra } = createWorkshopTavernControlEntry('ledger', 1, {
    kind: 'installation-ledger', installationId: '123e4567-e89b-42d3-a456-426614174000', revision: 1,
    registry: { trustDomain: 'preview', generation: '1', indexSha256: 'a'.repeat(64) }, planHash: 'a'.repeat(64),
    packages: [{
      packageId: 'mod:pub.one', displayName: 'One', installationOwnership: 'manual', version: '1.0.0',
      artifactSha256: 'a'.repeat(64), releaseDocumentSha256: 'a'.repeat(64),
      entries: [{ entryId: 'entry_script', kind: 'script', scriptId: recordedScriptId }],
    }],
    replacements: [],
  });
  return { entries: { 1: { uid: 1, extra } } };
}

/** Saves merged card extensions as SillyTavern does, and records each write by avatar. */
function persistMerges(page: ReturnType<typeof tavernPage>, extensions: Readonly<Record<string, Record<string, unknown>>>) {
  const merges: [string, unknown][] = [];
  const respond = page.host.hooks.respond!;
  page.host.hooks.respond = (request) => {
    if (request.pathname !== '/api/characters/merge-attributes') return respond(request);
    const { avatar, data } = request.body as { avatar: string; data: { extensions: Record<string, unknown> } };
    const target = extensions[avatar];
    if (!target) return { ok: false, status: 400 };
    merges.push([avatar, structuredClone(data.extensions)]);
    Object.assign(target, data.extensions);
    return jsonResponse({});
  };
  return merges;
}

const prepareReset = (page: ReturnType<typeof tavernPage>) => (
  page.bridge.prepareWorkshopGlobalReset as () => Promise<{ planHash: string; summary: Readonly<Record<string, number>> }>
)();
const applyReset = (page: ReturnType<typeof tavernPage>, planHash: string) => (
  page.bridge.applyWorkshopGlobalReset as (hash: string) => Promise<void>
)(planHash);

/** A SillyTavern page with Tavern Helper, persisted settings and Worldbook files behind `fetch`. */
function tavernPage(input: Readonly<{
  charLore?: readonly unknown[];
  characters?: readonly unknown[];
  roster?: unknown;
  persistedCharacters?: Readonly<Record<string, unknown>>;
  worldbooks?: Record<string, unknown>;
  deleteWorldbook?: (name: string) => unknown;
  loadWorldInfo?: boolean;
  beforeOwner?: (host: ReturnType<typeof createOwnerHost>) => void;
  /** The Worldbook list this page loaded. SillyTavern deletes only a book it names and reloads it on request. */
  listedNames?: readonly string[];
  /** How many list reloads receive a response that predates the current files, as on TauriTavern. */
  staleListReloads?: number;
}>) {
  const timers = createVirtualTimers();
  const host = createOwnerHost({ timers: timers.port });
  if (input.loadWorldInfo === false) delete host.context.loadWorldInfo;
  const worldbooks = host.server.worldbooks;
  for (const [name, book] of Object.entries(input.worldbooks ?? {})) worldbooks.set(name, book);
  host.server.charLore = [...(input.charLore ?? [])];
  host.context.characters = input.characters ?? [];
  host.context.characterId = 0;
  host.page.characterId = 'alice.png';
  host.page.listedWorldbooks = [...(input.listedNames ?? worldbooks.keys())];
  host.hooks.respond = ({ pathname, body }) => {
    if (pathname === '/api/characters/all') return jsonResponse(input.roster ?? input.characters ?? []);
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
    if (result === true) {
      worldbooks.delete(name);
      // SillyTavern drops the cache entry, but not a save queued with its object.
      host.worldInfoCache.delete(name);
    }
    return result;
  });
  if (input.worldbooks !== undefined || input.deleteWorldbook !== undefined) host.globals.deleteWorldbook = deleteWorldbook;
  input.beforeOwner?.(host);
  const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule, { timers: timers.port });
  return { bridge, host, timers, deleteWorldbook, updateWorldInfoList, worldbooks };
}

describe('Workshop owner bridge installation maintenance', () => {
  it('prepares and applies global reset across persisted characters and Workshop books', async () => {
    const name = `${prefix}global`;
    const page = tavernPage({
      characters: [],
      roster: [],
      worldbooks: { [name]: { entries: {} } },
    });
    const prepare = page.bridge.prepareWorkshopGlobalReset as () => Promise<{
      planHash: string;
      summary: { characters: number; worldbooks: number; regexes: number };
    }>;
    const prepared = await prepare();
    expect(prepared.summary).toMatchObject({ characters: 0, worldbooks: 1, regexes: 0 });
    await (page.bridge.applyWorkshopGlobalReset as (hash: string) => Promise<void>)(prepared.planHash);
    expect(page.worldbooks.has(name)).toBe(false);
  });

  it.each([
    ['a Regex the user added', (extensions: ResetExtensions) => { extensions.regex_scripts.push({ id: 'mine', scriptName: 'Mine', findRegex: '/b/', disabled: false }); }, false],
    ['a script\'s changed code', (extensions: ResetExtensions) => { extensions.tavern_helper.scripts[0]!.content = 'other()'; }, false],
    ['data a running script saved', (extensions: ResetExtensions) => { extensions.tavern_helper.scripts[0]!.data = { played: 3 }; }, true],
  ] as const)('checks a confirmed global reset against %s since its preview', async (_change, change, applies) => {
    const extensions: ResetExtensions = {
      regex_scripts: [{ id: 'workshop', scriptName: marker, findRegex: '/a/', disabled: false }],
      tavern_helper: { scripts: [{ type: 'script', id: 'user-script', name: 'Mine', content: 'start()', data: {} }] },
    };
    const card = { avatar: 'alice.png', name: 'Alice', data: { name: 'Alice', extensions } };
    const page = tavernPage({ roster: [card], characters: [card], persistedCharacters: { 'alice.png': card }, worldbooks: {} });
    const merged: unknown[] = [];
    const respond = page.host.hooks.respond!;
    page.host.hooks.respond = (request) => {
      if (request.pathname !== '/api/characters/merge-attributes') return respond(request);
      const { extensions: next } = (request.body as { data: { extensions: ResetExtensions } }).data;
      merged.push(structuredClone(next));
      Object.assign(extensions, next);
      return jsonResponse({});
    };
    const prepare = page.bridge.prepareWorkshopGlobalReset as () => Promise<{ planHash: string }>;
    const { planHash } = await prepare();
    change(extensions);
    // The controller reads again before it applies the plan the user confirmed.
    expect((await prepare()).planHash === planHash).toBe(applies);
    const applied = (page.bridge.applyWorkshopGlobalReset as (hash: string) => Promise<void>)(planHash);
    if (applies) {
      await applied;
      expect(merged).toEqual([{ regex_scripts: [] }]);
    } else {
      await expect(applied).rejects.toMatchObject({ code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT' });
      expect(merged).toEqual([]);
    }
  });

  it('writes only the cards that hold Workshop content, and only the parts it changes', async () => {
    const book = `${prefix}global`;
    const own = { type: 'script', id: 'own', name: 'Mine', content: 'start()' };
    const extensions: Record<string, Record<string, unknown>> = {
      'regex.png': { world: 'Private', regex_scripts: [{ scriptName: marker }, { scriptName: 'Mine' }], tavern_helper: { scripts: [own] } },
      'script.png': { regex_scripts: [{ scriptName: 'Mine' }], tavern_helper: { scripts: [{ ...own, id: recordedScriptId }, own] } },
      'primary.png': { world: book },
      // Its scripts are unreadable, which must not keep its Regexes.
      'broken.png': { regex_scripts: [{ scriptName: marker }], tavern_helper: { scripts: 'broken' } },
      'linked.png': {},
    };
    const cards = [...Object.entries(extensions), ['plain.png', { world: 'Private', regex_scripts: [{ scriptName: 'Mine' }] }] as const]
      .map(([avatar, saved]) => ({ avatar, name: avatar, data: { extensions: saved } }));
    const page = tavernPage({
      charLore: [{ name: 'linked', extraBooks: ['Private', book] }],
      characters: cards,
      persistedCharacters: Object.fromEntries(cards.map((card) => [card.avatar, card])),
      worldbooks: { [book]: recordedScriptBook() },
      beforeOwner: (host) => {
        const load = host.loadWorldInfoModule;
        host.loadWorldInfoModule = async () => ({
          ...await load(),
          charSetAuxWorlds: (name: string, extraBooks: string[]) => { host.server.charLore = [{ name, extraBooks }]; },
        });
      },
    });
    // `plain.png` is absent here, so the page refuses a write to it.
    const merges = persistMerges(page, extensions);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { planHash, summary } = await prepareReset(page);
    expect(summary).toMatchObject({ characters: 6, worldbooks: 1, regexes: 2, scripts: 1, retained: 2, unrecognized: 1, failures: 0 });
    expect(page.host.requestPaths()).not.toContain('/api/characters/get');
    await applyReset(page, planHash);
    expect(merges).toEqual([
      ['regex.png', { regex_scripts: [{ scriptName: 'Mine' }] }],
      ['script.png', { tavern_helper: { scripts: [own] } }],
      ['primary.png', { world: null }],
      ['broken.png', { regex_scripts: [] }],
    ]);
    expect(page.host.server.charLore).toEqual([{ name: 'linked', extraBooks: ['Private'] }]);
    expect(page.worldbooks.has(book)).toBe(false);
  });

  it('reads incomplete roster rows from the card, four at a time, and checks each written card there', async () => {
    const extensions = Object.fromEntries(Array.from({ length: 10 }, (_, index) => (
      [`card-${index}.png`, { regex_scripts: index === 7 ? [{ scriptName: marker }] : [] }]
    )));
    const page = tavernPage({
      roster: Object.keys(extensions).map((avatar) => ({ avatar, name: avatar, shallow: true, data: { extensions: {} } })),
      persistedCharacters: Object.fromEntries(Object.entries(extensions).map(([avatar, saved]) => [avatar, { avatar, data: { extensions: saved } }])),
      worldbooks: {},
    });
    const merges = persistMerges(page, extensions);
    const respond = page.host.hooks.respond!;
    let reading = 0;
    let most = 0;
    page.host.hooks.respond = (request) => {
      if (request.pathname !== '/api/characters/get') return respond(request);
      reading += 1;
      most = Math.max(most, reading);
      return new Promise((resolve) => {
        setImmediate(() => {
          reading -= 1;
          resolve(respond(request)!);
        });
      });
    };
    const reads = () => page.host.requestPaths().filter((path) => path === '/api/characters/get').length;

    const { planHash } = await prepareReset(page);
    expect({ reads: reads(), most }).toEqual({ reads: 10, most: 4 });
    await applyReset(page, planHash);
    expect(merges).toEqual([['card-7.png', { regex_scripts: [] }]]);
    expect(reads()).toBe(11);
  });

  it('applies each prepared global reset once', async () => {
    const page = tavernPage({ worldbooks: {} });
    const { planHash } = await prepareReset(page);
    await applyReset(page, planHash);
    await expect(applyReset(page, planHash)).rejects.toMatchObject({ reason: 'host-capability-unavailable' });
  });

  it('names what a global reset could not read and what it left behind', async () => {
    const book = `${prefix}global`;
    const card = { avatar: 'alice.png', name: 'Alice', data: { extensions: { world: book } } };
    const page = tavernPage({
      roster: [card, { avatar: 'gone.png', name: 'Gone' }], characters: [card], persistedCharacters: { 'alice.png': card },
      worldbooks: { [book]: { entries: {} } },
    });
    const respond = page.host.hooks.respond!;
    page.host.hooks.respond = (request) => request.pathname === '/api/characters/merge-attributes'
      ? { ok: false, status: 500 } : respond(request);
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { planHash, summary } = await (page.bridge.prepareWorkshopGlobalReset as () => Promise<{ planHash: string; summary: object }>)();
    const unread = { step: 'character-read', reason: 'host-http-error', count: 1 };
    expect(summary).toMatchObject({ failures: 1 });
    expect(consoleWarn).toHaveBeenCalledExactlyOnceWith(expect.any(String), [unread]);
    await expect((page.bridge.applyWorkshopGlobalReset as (hash: string) => Promise<void>)(planHash)).rejects.toMatchObject({
      reason: 'readback-mismatch',
      cause: { reason: 'host-http-error', providerStatus: 404 },
      failedSteps: [unread, { step: 'character-write', reason: 'host-http-error', count: 1 }],
    });
    // A failed card does not stop the rest of the reset.
    expect(page.worldbooks.has(book)).toBe(false);
  });

  it('does not report additional bindings as reset when the page cannot save them', async () => {
    const book = `${prefix}global`;
    const card = { avatar: 'alice.png', name: 'Alice', data: { extensions: {} } };
    const page = tavernPage({
      charLore: [{ name: 'alice', extraBooks: [book] }],
      roster: [card], characters: [card], persistedCharacters: { 'alice.png': card }, worldbooks: {},
    });
    const respond = page.host.hooks.respond!;
    page.host.hooks.respond = (request) => request.pathname === '/api/characters/merge-attributes' ? jsonResponse({}) : respond(request);
    const { planHash } = await (page.bridge.prepareWorkshopGlobalReset as () => Promise<{ planHash: string }>)();
    await expect((page.bridge.applyWorkshopGlobalReset as (hash: string) => Promise<void>)(planHash)).rejects.toMatchObject({
      reason: 'readback-mismatch', cause: { reason: 'host-capability-unavailable' },
    });
  });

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

  it.each([
    ['complete', 0],
    ['shallow', 1],
    ['omitted', 1],
    ['invalid', 1],
  ] as const)('shares a %s roster with the current card during maintenance', async (kind, addressed) => {
    const card = { avatar: 'alice.png', name: 'Alice', data: { extensions: { world: 'Primary' } } };
    const page = tavernPage({
      characters: [card],
      persistedCharacters: { 'alice.png': card },
      roster: kind === 'invalid' ? {} : kind === 'omitted' ? [] : [{ ...card, shallow: kind === 'shallow' }],
    });
    page.host.page.characterName = card.name;
    const reader = createSillyTavernWorkshopAdapter(page.bridge).createReadScope();
    const scan = await runPromise(reader.scanInstallations());
    const links = await runPromise(reader.describeCharacterLinks([]));
    reader.close();
    expect(scan.bindings.primary).toBe('Primary');
    expect(links.complete).toBe(kind !== 'invalid');
    const paths = page.host.requestPaths();
    expect(paths.filter((path) => path === '/api/characters/all')).toHaveLength(1);
    expect(paths.filter((path) => path === '/api/characters/get')).toHaveLength(addressed);
  });

  it('keeps the current card and saved links without fetching every card after a roster timeout', async () => {
    const card = { avatar: 'alice.png', name: 'Alice', data: { extensions: { world: 'Primary' } } };
    const other = { avatar: 'bob.png', name: 'Bob', data: { extensions: {} } };
    const page = tavernPage({
      characters: [card, other],
      persistedCharacters: { 'alice.png': card, 'bob.png': other },
      charLore: [{ name: 'bob', extraBooks: [prefix + 'saved'] }],
    });
    page.host.page.characterName = card.name;
    const respond = page.host.hooks.respond!;
    page.host.hooks.respond = (request) => request.pathname === '/api/characters/all'
      ? new Promise<never>(() => undefined) : respond(request);
    const reader = createSillyTavernWorkshopAdapter(page.bridge, { timers: page.timers.port }).createReadScope();
    const scan = runPromise(reader.scanInstallations());
    await vi.waitFor(() => expect(page.host.requestPaths()).toContain('/api/characters/all'));
    page.timers.advance(HOST_READ_TIMEOUT_MS);
    expect((await scan).bindings.primary).toBe('Primary');
    expect(await runPromise(reader.describeCharacterLinks([]))).toMatchObject({
      complete: false,
      diagnostic: { reason: 'host-operation-timeout' },
      cards: [{ characterId: 'bob.png', worldbookNames: [prefix + 'saved'] }],
    });
    reader.close();
    expect(page.host.requestPaths().filter((path) => path === '/api/characters/all')).toHaveLength(1);
    expect(page.host.requests.filter(r => r.pathname === '/api/characters/get').map(r => r.body))
      .toEqual([{ avatar_url: 'alice.png' }]);
  });

  it('uses only the remaining roster time to fill missing card links', async () => {
    const card = { avatar: 'alice.png', name: 'Alice', data: { extensions: { world: 'Primary' } } };
    const page = tavernPage({ characters: [card, { avatar: 'bob.png', name: 'Bob' }] });
    page.host.page.characterName = card.name;
    const remaining = 500;
    page.host.hooks.respond = ({ pathname }) => {
      if (pathname === '/api/characters/all') {
        page.timers.advance(HOST_READ_TIMEOUT_MS - remaining);
        return jsonResponse([card]);
      }
      if (pathname === '/api/characters/get') return new Promise<never>(() => undefined);
    };
    const reader = createSillyTavernWorkshopAdapter(page.bridge, { timers: page.timers.port }).createReadScope();
    await runPromise(reader.scanInstallations());
    const links = runPromise(reader.describeCharacterLinks([]));
    await vi.waitFor(() => expect(page.host.requestPaths()).toContain('/api/characters/get'));
    page.timers.advance(remaining);
    await expect(links).resolves.toMatchObject({ complete: false, diagnostic: { reason: 'host-operation-timeout' } });
    expect(page.host.requests.find(r => r.pathname === '/api/characters/get')?.signal?.aborted).toBe(true);
    reader.close();
  });

  it('finds switch-only sources from durable primary links only for migration', async () => {
    const page = tavernPage({
      characters: [
        { avatar: 'source.png', name: '《道渊》v5.6', shallow: true },
        { avatar: 'other.png', name: 'Other', data: { extensions: { world: 'Private' } } },
      ],
      persistedCharacters: {
        'source.png': { name: '《道渊》v5.6', data: { extensions: { world: 'Source' } } },
      },
    });
    const reader = createSillyTavernWorkshopAdapter(page.bridge).createReadScope({ freshness: 'durable' });
    expect((await runPromise(reader.describeCharacterLinks([]))).migrationCards).toBeUndefined();
    expect((await runPromise(reader.describeCharacterLinks([], true))).migrationCards)
      .toEqual([{ characterId: 'source.png', primary: 'Source', coreVersion: '5.6.0' }]);
  });

  it('carries only the source card\'s own built-in DLC Regex switches', async () => {
    const [id, scriptName] = cardBuiltinRegexes('5.6.0').get('daoyuan.regex.mvu_statusbar')!;
    const [creatorId] = cardBuiltinRegexes('5.6.0').get('daoyuan.regex.开局创造人物2')!;
    const page = tavernPage({
      characters: [{ avatar: 'source.png', name: '《道渊》v5.6', shallow: true }],
      persistedCharacters: {
        'source.png': { name: '《道渊》v5.6', data: { extensions: { world: 'Source', regex_scripts: [
          { id, scriptName, disabled: true },
          // A renamed built-in Regex is no longer the reviewed one.
          { id: creatorId, scriptName: 'x'.repeat(WORKSHOP_CONTENT_LIMITS.name + 1), disabled: false },
          { id: '123e4567-e89b-42d3-a456-426614174000', scriptName: 'Player Regex', disabled: false },
        ] } } },
      },
    });
    const reader = createSillyTavernWorkshopAdapter(page.bridge).createReadScope({ freshness: 'durable' });
    expect((await runPromise(reader.describeCharacterLinks([], true))).migrationCards)
      .toEqual([{ characterId: 'source.png', primary: 'Source', coreVersion: '5.6.0', regexes: [{ id, scriptName, enabled: false }] }]);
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
    ))).toEqual(['/api/settings/get', 'alice.png', '/api/characters/all', 'bob.png', 'dave.png']);
  });

  it('reads an avatar omitted from the durable roster once and rejects a mismatched fallback identity', async () => {
    const stale = { avatar: 'missed.png', name: 'Old', data: {} };
    const page = tavernPage({
      roster: [{ avatar: 'ambiguous.png', name: 'Ambiguous' }],
      characters: [stale, stale],
      persistedCharacters: {
        'missed.png': { avatar: 'missed.png', name: 'Saved', data: { extensions: { world: prefix + 'saved' } } },
        'ambiguous.png': { avatar: 'different.png', data: {} },
      },
    });
    const links = await runPromise(createSillyTavernWorkshopAdapter(page.bridge).describeCharacterLinks([]));
    expect(links).toMatchObject({ complete: false, diagnostic: { reason: 'character-response-invalid' },
      cards: [{ characterId: 'missed.png', displayName: 'Saved', worldbookNames: [prefix + 'saved'] }] });
    expect(page.host.requests.filter(r => r.pathname === '/api/characters/get').map(r => r.body))
      .toEqual([{ avatar_url: 'ambiguous.png' }, { avatar_url: 'missed.png' }]);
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
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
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
    // The page names the first failure; the Console counts them all, without card names.
    expect(consoleWarn.mock.calls.map(([, rows]) => rows)).toEqual([[
      { step: 'character-read', reason: 'host-http-error', count: 1 },
      { step: 'character-read', reason: 'character-response-invalid', count: 1 },
    ]]);
  });

  it('keeps primary links when saved settings cannot be read', async () => {
    const page = tavernPage({
      characters: [{ avatar: 'bob.png', name: 'Bob', data: { extensions: { world: `${prefix}b` } } }],
    });
    const respond = page.host.hooks.respond!;
    page.host.hooks.respond = request => request.pathname === '/api/settings/get'
      ? { ok: false, status: 503 }
      : respond(request);
    await expect((page.bridge.describeWorkshopCharacterLinks as (input: unknown) => Promise<unknown>)(
      { characterIds: [] },
    )).resolves.toMatchObject({
      complete: false,
      cards: [{ characterId: 'bob.png', worldbookNames: [`${prefix}b`] }],
      diagnostic: { reason: 'host-http-error', providerStatus: 503 },
    });
  });

  it('stops reading incomplete cards when the inspection is cancelled', async () => {
    const characters = Array.from({ length: 9 }, (_, i) => ({ avatar: i + '.png' }));
    const page = tavernPage({ characters });
    const controller = new AbortController();
    const cancellation = new Error('Inspection cancelled');
    let reads = 0;
    page.host.hooks.respond = async ({ pathname }) => {
      if (pathname === '/api/characters/all') return jsonResponse(characters);
      if (pathname === '/api/characters/get') {
        if (++reads === 4) controller.abort(cancellation);
        return jsonResponse({ data: {} });
      }
      return jsonResponse({ settings: JSON.stringify({ world_info_settings: { world_info: {} } }) });
    };
    await expect((page.bridge.describeWorkshopCharacterLinks as (input: unknown) => Promise<unknown>)(
      { characterIds: [], signal: controller.signal },
    )).rejects.toBe(cancellation);
    expect(page.host.requestPaths().filter((path) => path === '/api/characters/get')).toHaveLength(4);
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
      await expect(describe(tavernPage({
        characters: [...characters, character],
        persistedCharacters: reason === 'character-response-invalid' ? { 'frank.png': character } : {},
      })))
        .resolves.toMatchObject({ complete: false, diagnostic: { reason } });
    }
  });

  it('finds the requested primary owner after 1,024 unlinked cards with one roster read per scope', async () => {
    const name = prefix + 'B';
    const stale = { avatar: 'bob.png', name: 'Bob', data: { extensions: {} } };
    const roster: unknown[] = [
      ...Array.from({ length: 1024 }, (_, i) => ({ avatar: i + '.png', shallow: true, data: { extensions: { world: '' } } })),
      { ...stale, data: { extensions: { world: name } } },
    ];
    const page = tavernPage({ characters: [stale], roster });
    const adapter = createSillyTavernWorkshopAdapter(page.bridge);
    const scope = adapter.createReadScope();
    for (const ids of [[], ['bob.png']]) {
      expect(await runPromise(scope.describeCharacterLinks(ids))).toMatchObject({
        complete: true, cards: [{ characterId: 'bob.png', worldbookNames: [name] }],
      });
    }
    expect(page.host.requestPaths().filter(path => path.startsWith('/api/characters/'))).toEqual(['/api/characters/all']);
    scope.close();
    roster.pop();
    roster.push(stale);
    const fresh = adapter.createReadScope();
    expect(await runPromise(fresh.describeCharacterLinks([]))).toMatchObject({ complete: true, cards: [] });
    fresh.close();
  });

  it('keeps a requested card’s known links when the linked-card list is truncated', async () => {
    const world = prefix + 'shared';
    const roster = Array.from({ length: 1025 }, (_, i) => ({ avatar: i + '.png', data: { extensions: { world } } }));
    const links = await runPromise(createSillyTavernWorkshopAdapter(tavernPage({ roster }).bridge).describeCharacterLinks(['1024.png']));
    expect(links.complete).toBe(false);
    expect(links.cards.find(card => card.characterId === '1024.png')?.worldbookNames).toEqual([world]);
  });

  it.each([
    { roster: [{ data: {} }], reason: 'character-response-invalid' },
    { roster: {}, reason: 'character-response-invalid' },
  ])('marks invalid roster coverage as $reason', async ({ roster, reason }) => {
    const page = tavernPage({ roster });
    const links = await runPromise(createSillyTavernWorkshopAdapter(page.bridge).describeCharacterLinks([]));
    expect(links).toMatchObject({ complete: false, diagnostic: { reason } });
  });

  it.each(['native read', 'settled native save', 'unrelated pending book'])('deletes an unchanged book after %s', async scenario => {
    const name = prefix + 'unchanged';
    const raw = { entries: {} };
    const other = { entries: {}, originalData: { retained: true } };
    const alice = { avatar: 'alice.png', name: 'Alice', data: { extensions: { world: 'Primary' } } };
    const page = tavernPage({ worldbooks: { [name]: raw }, characters: [alice], persistedCharacters: { 'alice.png': alice } });
    page.host.page.characterName = 'Alice';
    if (scenario === 'native read') await page.host.loadWorldInfo(name);
    if (scenario === 'settled native save') await page.host.saveWorldInfo(name, raw, true);
    if (scenario === 'unrelated pending book') await page.host.saveWorldInfo('Personal notes', other);
    await (page.bridge.deleteWorldbook as (name: string, raw: string) => Promise<void>)(name, JSON.stringify(raw));
    page.timers.advance(NATIVE_WORLDBOOK_SAVE_DELAY_MS);
    await page.host.saveWorldInfo.debounced();
    expect(await (page.bridge.getWorldbookNames as () => Promise<string[]>)()).not.toContain(name);
    expect((await runPromise(createSillyTavernWorkshopAdapter(page.bridge).scanInstallations())).books).toEqual([]);
    if (scenario === 'unrelated pending book') expect(page.worldbooks.get('Personal notes')).toEqual(other);
  });

  it('refuses a save the page queued for the book before a confirmed deletion', async () => {
    const name = prefix + 'queued';
    const raw = { entries: { 0: { uid: 0, content: 'Ledger' } } };
    const alice = { avatar: 'alice.png', name: 'Alice', data: { extensions: { world: 'Primary' } } };
    const page = tavernPage({ worldbooks: { [name]: raw }, characters: [alice], persistedCharacters: { 'alice.png': alice } });
    page.host.page.characterName = 'Alice';
    // The editor saves its unchanged document; the save waits in the stock debounce.
    void page.host.saveWorldInfo(name, await page.host.loadWorldInfo(name));
    await (page.bridge.deleteWorldbook as (name: string, raw: string) => Promise<void>)(name, JSON.stringify(raw));
    page.timers.advance(NATIVE_WORLDBOOK_SAVE_DELAY_MS);
    await page.host.saveWorldInfo.debounced();
    expect(page.host.requestPaths()).toContain('/api/worldinfo/edit');
    expect(await (page.bridge.getWorldbookNames as () => Promise<string[]>)()).not.toContain(name);
    expect((await runPromise(createSillyTavernWorkshopAdapter(page.bridge).scanInstallations())).books).toEqual([]);
  });

  it('keeps saving the editor\'s document after a deletion Helper refuses', async () => {
    const name = prefix + 'refused';
    const raw = { entries: { 0: { uid: 0, content: 'Ledger' } } };
    const page = tavernPage({ worldbooks: { [name]: raw }, deleteWorldbook: () => false });
    const editor = await page.host.loadWorldInfo(name) as { entries: Record<string, { content: string }> };
    void page.host.saveWorldInfo(name, editor);
    await expect((page.bridge.deleteWorldbook as (name: string, raw: string) => Promise<void>)(name, JSON.stringify(raw)))
      .rejects.toThrow();
    editor.entries[0]!.content = 'Edited';
    void page.host.saveWorldInfo(name, editor);
    page.timers.advance(NATIVE_WORLDBOOK_SAVE_DELAY_MS);
    await page.host.saveWorldInfo.debounced();
    expect(page.worldbooks.get(name)).toEqual({ entries: { 0: { uid: 0, content: 'Edited' } } });
  });

  it('keeps saving a working copy that a native duplicate also caches under its own name', async () => {
    const name = prefix + 'duplicated';
    const raw = { entries: { 0: { uid: 0, content: 'Ledger' } } };
    const page = tavernPage({ worldbooks: { [name]: raw } });
    const editor = await page.host.loadWorldInfo(name) as { entries: Record<string, { content: string }> };
    // SillyTavern's duplicate caches the editor's object under the new name too.
    await page.host.saveWorldInfo('Personal copy', editor, true);
    await (page.bridge.deleteWorldbook as (name: string, raw: string) => Promise<void>)(name, JSON.stringify(raw));
    editor.entries[0]!.content = 'Edited copy';
    await page.host.saveWorldInfo('Personal copy', editor, true);
    expect(page.worldbooks.get('Personal copy')).toEqual({ entries: { 0: { uid: 0, content: 'Edited copy' } } });
    expect(page.worldbooks.has(name)).toBe(false);
  });

  it.each(['absent', 'different cache', 'active'])('checks the Tauri persistence module directly when its queue is %s', async queue => {
    const name = prefix + 'tauri';
    const book = { entries: {} };
    const flush = vi.fn(async () => {});
    const page = tavernPage({ worldbooks: { [name]: book }, beforeOwner(host) {
      const load = host.loadWorldInfoModule;
      host.loadWorldInfoModule = async (_owner?: Window, module?: string) => {
        const active = { ...await load(), flushWorldInfoSaves: flush };
        if (module === 'world-info-persistence') {
          if (queue === 'absent') throw new TypeError('Module unavailable in 2.3');
          return { ...active, worldInfoCache: queue === 'active' ? active.worldInfoCache : new Map(), deleteWorldInfoDocument() {} };
        }
        return active;
      };
      host.worldInfoCache.set(name, book);
    } });
    await (page.bridge.deleteWorldbook as (name: string, raw: string) => Promise<void>)(name, JSON.stringify(book));
    if (queue === 'active') expect(flush).not.toHaveBeenCalled();
    else expect(flush).toHaveBeenCalledWith('workshop', [name]);
    expect(page.worldbooks.has(name)).toBe(false);
  });

  it.each(['stock', 'Tauri 2.3'])('refuses an outstanding %s immediate edit and admits a retry after its HTTP receipt', async hostType => {
    const name = prefix + 'immediate';
    const book = { entries: {} };
    const flush = vi.fn(async () => {});
    const alice = { avatar: 'alice.png', name: 'Alice', data: { extensions: { world: 'Primary' } } };
    const page = tavernPage({ worldbooks: { [name]: book }, characters: [alice], persistedCharacters: { 'alice.png': alice },
      beforeOwner(host) {
        const load = host.loadWorldInfoModule;
        if (hostType === 'Tauri 2.3') host.loadWorldInfoModule = async () => ({ ...await load(), flushWorldInfoSaves: flush });
      },
    });
    page.host.page.characterName = 'Alice';
    const respond = page.host.hooks.respond!;
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    page.host.hooks.respond = request => request.pathname === '/api/worldinfo/edit'
      ? held.then(() => jsonResponse(page.host.persisted(request))) : respond(request);
    const write = page.host.saveWorldInfo(name, book, true);
    const remove = () => (page.bridge.deleteWorldbook as (name: string, raw: string) => Promise<void>)(name, JSON.stringify(book));
    try {
      await expect(remove()).rejects.toMatchObject({ conflict: 'target-changed' });
      expect(page.deleteWorldbook).not.toHaveBeenCalled();
    } finally { release(); await write; }
    await remove();
    expect(await (page.bridge.getWorldbookNames as () => Promise<string[]>)()).not.toContain(name);
    expect((await runPromise(createSillyTavernWorkshopAdapter(page.bridge).scanInstallations())).books).toEqual([]);
  });

  it('preserves a replacement committed while the native list reload is in flight', async () => {
    const name = prefix + 'unlisted';
    const book = { entries: {} };
    const page = tavernPage({ worldbooks: { [name]: book }, listedNames: [] });
    let release!: () => void;
    page.host.hooks.reloadWorldbookList = () => new Promise(resolve => {
      release = () => { page.host.page.listedWorldbooks = [name]; resolve(); };
    });
    const outcome = (page.bridge.deleteWorldbook as (name: string, raw: string) => Promise<void>)(name, JSON.stringify(book));
    await vi.waitFor(() => expect(release).toBeDefined());
    const replacement = { entries: { 3: { uid: 3, content: 'another tab' } } };
    page.worldbooks.set(name, replacement);
    release();
    await expect(outcome).rejects.toMatchObject({ conflict: 'target-changed' });
    expect(page.deleteWorldbook).not.toHaveBeenCalled();
    expect(page.worldbooks.get(name)).toEqual(replacement);
  });

  it('deletes an unchanged Workshop book and confirms it left the persisted index', async () => {
    const book = { entries: { 0: { uid: 0, comment: 'DaoYuan Workshop · Installation Ledger' } } };
    const page = tavernPage({ worldbooks: { [`${prefix}e`]: book, 'Personal notes': { entries: {} } } });
    const remove = page.bridge.deleteWorldbook as (name: unknown, expected: unknown) => Promise<void>;

    await expect(remove('Personal notes', canonicalizeJson({ entries: {} })))
      .rejects.toThrow(TypeError);
    await expect(remove(`${prefix}e`, canonicalizeJson({ entries: {} }))).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
    });
    expect(page.deleteWorldbook).not.toHaveBeenCalled();

    await remove(`${prefix}e`, canonicalizeJson(book));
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

    await expect(detach(`${prefix}e`, canonicalizeJson({ entries: {} }))).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
    });
    expect(page.host.requestPaths()).not.toContain('/api/worldinfo/edit');

    page.host.requests.length = 0;
    await detach(`${prefix}e`, canonicalizeJson(book));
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
      canonicalizeJson(book),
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
      canonicalizeJson(book),
    );

    expect(page.updateWorldInfoList).toHaveBeenCalledTimes(reloads);
    expect(page.worldbooks.size).toBe(0);
  });

  it('does not reload the list for a book it already names', async () => {
    const book = { entries: {} as Record<string, unknown> };
    const page = tavernPage({ worldbooks: { [`${prefix}e`]: book }, listedNames: [`${prefix}e`] });

    await (page.bridge.deleteWorldbook as (name: unknown, expected: unknown) => Promise<void>)(
      `${prefix}e`,
      canonicalizeJson(book),
    );

    expect(page.updateWorldInfoList).not.toHaveBeenCalled();
  });

  it('reports a deletion the host still refuses after two list reloads', async () => {
    const book = { entries: {} as Record<string, unknown> };
    const page = tavernPage({ worldbooks: { [`${prefix}e`]: book }, listedNames: [], staleListReloads: 5 });

    await expect((page.bridge.deleteWorldbook as (name: unknown, expected: unknown) => Promise<void>)(
      `${prefix}e`,
      canonicalizeJson(book),
    )).rejects.toMatchObject({ reason: 'host-response-invalid' });
    expect(page.updateWorldInfoList).toHaveBeenCalledTimes(2);
    expect(page.worldbooks.get(`${prefix}e`)).toEqual(book);
  });

  it('offers deletion only when Tavern Helper can delete', () => {
    expect(tavernPage({}).bridge).not.toHaveProperty('deleteWorldbook');
  });
});
