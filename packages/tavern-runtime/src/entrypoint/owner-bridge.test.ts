import { tavernText } from '../messages';
import { IDBFactory } from 'fake-indexeddb';
import { runInNewContext } from 'node:vm';
import { workshopCharacterPoolReplaceString } from '@daoyuan/domain/tavern/character-regex-contract';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HOST_READ_TIMEOUT_MS, HOST_WRITE_TIMEOUT_MS } from '../host-operations/errors';
import { createObservedTimers, type ObservedTimers } from '../host-operations/__fixtures__/observed-timers';
import { NATIVE_WORLDBOOK_SAVE_DELAY_MS } from '../host-operations/__fixtures__/silly-tavern-world-info';
import { readHostFailureEvidence } from '../host-operations/report';
import { persistMaintenancePlan } from '../controller/maintenance/repair-apply';
import { createApplyWriter } from '../controller/apply-writer';
import { diagnoseTavernHostFailure } from '../shared/diagnostics';
import { createSillyTavernWorkshopAdapter, WorkshopTavernMutationConflictError } from '../adapters';
import { WorkshopBootstrapError } from './bootstrap-error';
import { connectCharacterPoolPreparation } from '../runtime/character-pool-preparation';
import { createWorkshopTavernOwnerBridge, type WorkshopTavernOwnerBridgeOptions } from './owner-bridge';
import { persistedWorldbookEntry, projectedWorldbookEntry } from './__fixtures__/worldbook-entry';
import { createTavernHelperHostFixture } from './__fixtures__/tavern-helper-host';
import {
  createOwnerHost, jsonResponse, SETTINGS_SAVE_DELAY_MS, type HostResponse, type OwnerHost,
} from './__fixtures__/owner-host';
import { fromAsync } from '../shared/__fixtures__/from-async';
import { runPromise } from '@daoyuan/effect-kit/run';

type Operation = (...args: unknown[]) => unknown;
type Operations = Readonly<Record<string, Operation>>;

function operations(value: unknown): Operations {
  return value as Operations;
}

/** The page clock of every host, owner and adapter a test creates; it moves only when the test advances it. */
let clock: ObservedTimers;
beforeEach(() => { clock = createObservedTimers(); });

/** A host page whose debounced saves wait on the test's clock. */
function ownerHost(options: Parameters<typeof createOwnerHost>[0] = {}): OwnerHost {
  return createOwnerHost({ ...options, timers: clock.port });
}

/** The owner bridge over `host`, with its operations callable. */
function ownerBridge(host: OwnerHost, options: WorkshopTavernOwnerBridgeOptions = {}): Operations {
  host.globals.indexedDB ??= new IDBFactory();
  return operations(createWorkshopTavernOwnerBridge(
    host.window, undefined, host.loadWorldInfoModule, { timers: clock.port, ...options },
  ));
}

/** The adapter a controller uses over `bridge`, its read deadlines on the test's clock. */
function adapterOf(bridge: Readonly<Record<string, unknown>>) {
  return createSillyTavernWorkshopAdapter(bridge, { timers: clock.port });
}

/** The bridge's own writers, or the apply submission writers it publishes. */
function writersOf(host: OwnerHost, path: string): Operations {
  const bridge = ownerBridge(host);
  return path === 'apply' ? operations(bridge.applyWorldbookWrites) : bridge;
}

/** An operation's outcome as data, so one assertion covers success and refusal. */
function settle(operation: unknown): Promise<unknown> {
  return Promise.resolve(operation).then((value) => ({ value }), (error: unknown) => ({ error }));
}

const MUTATION_CONFLICT = { code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT' };
/** A refusal under the public target-changed class that names the guard and checkpoint that produced it. */
const refusedBy = (conflictOrigin: string, conflictCheckpoint: string) => ({
  ...MUTATION_CONFLICT, conflict: 'target-changed', conflictOrigin, conflictCheckpoint,
});
const NOT_SUBMITTED = { code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED' };

/** A host page with additional bindings that SillyTavern has already saved. */
const currentBindings = { primary: 'Primary', additional: ['Existing'] };
const targetBindings = { primary: 'Primary', additional: ['Existing', 'Managed'] };

function bindingsHost(): OwnerHost {
  const host = ownerHost();
  host.page.bindings = currentBindings;
  host.setPersistedAdditional(currentBindings.additional);
  const load = host.loadWorldInfoModule;
  host.loadWorldInfoModule = async () => ({
    ...await load(),
    world_info: { charLore: [{ name: 'character', extraBooks: (host.page.bindings as typeof currentBindings).additional }] },
  });
  return host;
}

function nativeBindingsHost() {
  const host = bindingsHost();
  host.context.menuType = 'character_edit';
  host.server.worldNames = [...targetBindings.additional];
  host.page.listedWorldbooks = [...targetBindings.additional];
  const set = vi.fn((_key: string, names: string[]) => {
    host.page.pendingAdditional = names.map(name => name.trim());
    (host.context.saveSettingsDebounced as () => void)();
  });
  const load = host.loadWorldInfoModule;
  host.loadWorldInfoModule = async () => ({
    ...await load(), get world_names() { return host.page.listedWorldbooks; }, charSetAuxWorlds: set,
  });
  return { host, set };
}

function rebind(writers: Operations, target: unknown = targetBindings): Promise<unknown> {
  return Promise.resolve(writers.rebindWorkshopCharacterWorldbooks!('character.png', currentBindings, target));
}

/** A host page holding Worldbook `name` both in persistence and in Helper's list. */
function worldbookHost(name: string, book: unknown, options?: Parameters<typeof createOwnerHost>[0]): OwnerHost {
  const host = ownerHost(options);
  host.server.worldbooks.set(name, book);
  host.page.listedWorldbooks = [name];
  return host;
}

/** Models a still-live bridge published before apply submission support. */
function legacyOwnerAdapter(bridge: Readonly<Record<string, unknown>>) {
  const legacy = { ...bridge };
  delete legacy.applyWorldbookWrites;
  return adapterOf(legacy);
}

function ownerSource(overrides: Readonly<Record<string, unknown>>): Window {
  return {
    eventOn: () => ({ stop() {} }),
    getCurrentCharacterId: () => undefined,
    getCurrentCharacterName: () => undefined,
    getWorldbookNames: () => undefined,
    getCharWorldbookNames: () => undefined,
    getWorldbook: () => undefined,
    getTavernRegexes: () => undefined,
    rebindCharWorldbooks: () => undefined,
    builtin: { saveSettings: async () => undefined },
    ...overrides,
  } as unknown as Window;
}

/** Completes `source` with the host functions the bridge requires at creation. */
function withRequiredOwnerCapabilities(source: Window): Window {
  const sourceRecord = source as unknown as Record<string, unknown>;
  const sillyTavern = sourceRecord.SillyTavern as Readonly<{
    getContext?: (...args: unknown[]) => unknown;
  }> | undefined;
  const getContext = sillyTavern?.getContext;
  return {
    document,
    fetch: () => undefined,
    eventRemoveListener: () => undefined,
    setCurrentCharLorebooks: () => undefined,
    ...sourceRecord,
    ...(typeof getContext === 'function'
      ? {
          SillyTavern: {
            ...sillyTavern,
            getContext: (...args: unknown[]) => {
              const context = getContext.apply(sillyTavern, args);
              return {
                getRequestHeaders: () => ({}),
                getPresetManager: () => null,
                getOneCharacter: async () => undefined,
                selectCharacterById: async () => undefined,
                reloadCurrentChat: async () => undefined,
                saveSettingsDebounced: () => undefined,
                ...(typeof context === 'object' && context !== null
                  ? context
                  : {}),
              };
            },
          },
        }
      : {}),
  } as unknown as Window;
}

/**
 * SillyTavern's character form: the hidden card JSON, the edited card's
 * avatar and one visible field. A null avatar puts it in create mode.
 */
function setCharacterEditorJsonData(value: string, editedAvatar: string | null = 'character.png'): HTMLInputElement {
  const form = document.createElement('form');
  form.id = 'form_create';
  form.setAttribute('actiontype', editedAvatar === null ? 'createcharacter' : 'editcharacter');
  const field = Object.assign(document.createElement('input'), {
    id: 'character_json_data', name: 'json_data', type: 'hidden', value,
  });
  const avatar = Object.assign(document.createElement('input'), {
    id: 'avatar_url_pole', name: 'avatar_url', type: 'hidden', value: editedAvatar ?? 'previous.png',
  });
  const description = Object.assign(document.createElement('textarea'), {
    id: 'description_textarea', name: 'description', value: 'Unsaved draft',
  });
  form.append(field, avatar, description);
  document.body.replaceChildren(form);
  return field;
}

const rulesWithoutIds = [
  { scriptName: 'Third-party without an ID' },
  { scriptName: 'Third-party with an empty ID', id: '' },
  { scriptName: 'Third-party with a null ID', id: null },
];

// Selecting a character opens the native Regex panel, which assigns UUIDs only in memory.
const renderRegexPanel = (rules: unknown[]) => rules.map((rule) => (
  typeof rule === 'object' && rule !== null && !('id' in rule && rule.id)
    ? { ...rule, id: crypto.randomUUID() }
    : rule
));

function persistedTavernSettings(
  worldbookNames: readonly string[],
  charLore: readonly unknown[] = [],
): Readonly<Record<string, unknown>> {
  return {
    settings: JSON.stringify({
      world_info_settings: {
        world_info: { charLore },
      },
    }),
    world_names: worldbookNames,
  };
}

type SettingsFile = { world_info_settings: { world_info: { charLore?: { name: string; extraBooks: string[] }[] } } };

function gate() {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => { open = resolve; });
  return { open, promise };
}

/** Each tab starts with its own settings snapshot. The stock POST replaces the entire file. */
function settingsTab(file: { json: string; indexedDB: IDBFactory }, name: string) {
  const host = ownerHost();
  const settings = JSON.parse(file.json) as SettingsFile;
  const live = settings.world_info_settings.world_info;
  const load = host.loadWorldInfoModule;
  host.loadWorldInfoModule = async () => ({ ...await load(), world_info: live });
  const accountStorage = { getState: () => ({}) };
  host.context.accountStorage = accountStorage;
  const extensions = {};
  host.context.extensionSettings = extensions;
  class PageTextEncoder extends TextEncoder {}
  host.globals.TextEncoder = PageTextEncoder;
  const script = { settings };
  class CompressionWorker { postMessage(_value: unknown) {} terminate() {} }
  host.globals.Worker = CompressionWorker;
  const writers = (path = 'direct') => {
    host.globals.indexedDB = file.indexedDB;
    const bridge = operations(createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule, { timers: clock.port }));
    return path === 'apply' ? operations(bridge.applyWorldbookWrites) : bridge;
  };
  const bindings = { primary: null, additional: [] };
  host.page.characterId = name + '.png';
  host.page.bindings = bindings;
  const setRows = vi.fn(({ additional }: { additional: string[] }) => {
    (live.charLore ??= []).push({ name, extraBooks: additional });
  });
  host.globals.setCurrentCharLorebooks = setRows;
  let beforeDelivery: Promise<void> | undefined;
  host.hooks.respond = async ({ pathname, body }) => {
    if (pathname === '/api/settings/save') {
      const delay = beforeDelivery;
      beforeDelivery = undefined;
      await delay;
      file.json = JSON.stringify(body);
      return jsonResponse({ ok: true });
    }
    return jsonResponse({ settings: file.json, world_names: [] });
  };
  const save = async (compression?: Promise<void>, revision?: string) => {
    const payload = { firstRun: false, accountStorage: accountStorage.getState(),
      world_info_settings: settings.world_info_settings, extension_settings: extensions };
    const body = JSON.stringify(payload);
    if (compression) {
      const Worker = host.globals.Worker as typeof CompressionWorker;
      const worker = new Worker();
      worker.postMessage([new PageTextEncoder().encode(body), {}]);
      await compression;
      worker.terminate();
    }
    const response = await host.window.fetch('/api/settings/save', { method: 'POST', body,
      headers: revision ? { 'X-TauriTavern-Settings-Revision': revision } : undefined,
    });
    if (!response.ok) throw new Error('Settings save failed: ' + response.status);
    script.settings = payload;
    await host.events.emit('settings_updated');
  };
  host.context.saveSettingsDebounced = () => { void save(); };
  const bind = (writers: Operations) => writers.rebindWorkshopCharacterWorldbooks!(
    host.page.characterId, bindings, { primary: null, additional: ['Book ' + name] },
  );
  const saved = async () => {
    const response = await host.window.fetch('/api/settings/get', { method: 'POST' });
    return (JSON.parse((await response.json() as { settings: string }).settings) as SettingsFile).world_info_settings.world_info.charLore;
  };
  return { host, live, script, extensions, writers, bind, save, saved, setRows, holdDelivery: (wait: Promise<void>) => { beforeDelivery = wait; } };
}

describe('native whole-file settings saves', () => {
  const file = () => ({ json: JSON.stringify({ world_info_settings: { world_info: {} } }), indexedDB: new IDBFactory() });

  function unlistedBook(disk: ReturnType<typeof file>, duringReload: () => Promise<void>) {
    const tab = settingsTab(disk, 'A');
    const { host } = tab;
    host.page.listedWorldbooks = [];
    host.context.menuType = 'character_edit';
    const load = host.loadWorldInfoModule;
    host.loadWorldInfoModule = async () => ({
      ...await load(),
      get world_names() { return host.page.listedWorldbooks; },
      charSetAuxWorlds: (_key: string, additional: string[]) => {
        tab.setRows({ additional });
        return tab.save();
      },
    });
    const respond = host.hooks.respond!;
    host.hooks.respond = request => request.pathname === '/api/settings/get'
      ? jsonResponse({ settings: disk.json, world_names: ['Book A'] }) : respond(request);
    host.hooks.reloadWorldbookList = async () => {
      const response = await host.window.fetch('/api/settings/get', { method: 'POST' });
      await duringReload();
      host.page.listedWorldbooks = (await response.json() as { world_names: string[] }).world_names;
    };
    return tab;
  }

  it.each([
    // The other tab saved this card's links: the saved row differs.
    ['A', refusedBy('persisted-target-changed', 'binding-settings-read')],
    // It saved another card's links, which this page's whole-file save would drop.
    ['B', refusedBy('working-copy-diverged', 'binding-pre-setter')],
  ])('preserves links another tab saves for %s during the native list refresh', async (name, refusal) => {
    const disk = file();
    const other = settingsTab(disk, name);
    other.live.charLore = [{ name, extraBooks: ['Private notes'] }];
    const tab = unlistedBook(disk, () => other.save());

    await expect(tab.bind(tab.writers('apply'))).rejects.toMatchObject(refusal);
    expect(tab.host.requestPaths()).not.toContain('/api/settings/save');
    expect(await tab.saved()).toEqual([{ name, extraBooks: ['Private notes'] }]);
  });

  it('admits a binding after an unrelated settings save finishes during the list refresh', async () => {
    const tab = unlistedBook(file(), () => tab.save());
    await tab.bind(tab.writers('apply'));
    expect(await tab.saved()).toEqual([{ name: 'A', extraBooks: ['Book A'] }]);
  });

  it.each(['none', 'settings', 'delete'])('uses a binding confirmation once, with intervening write %s', async change => {
    const tab = settingsTab(file(), 'A');
    const bridge = tab.writers();
    const key = {};
    await operations(bridge.applyWorldbookWrites).rebindWorkshopCharacterWorldbooks!(
      'A.png', { primary: null, additional: [] }, { primary: null, additional: ['Book A'] }, undefined, key,
    );
    if (change === 'settings') await tab.save();
    if (change === 'delete') await tab.host.window.fetch('/api/worldinfo/delete', { method: 'POST' });
    const readNames = async (options: unknown) => {
      const scope = operations(bridge.createWorkshopReadScope!(options));
      try { return await scope.getWorldbookNames!(); }
      finally { scope.close!(); }
    };
    const reads = () => tab.host.requestPaths().filter(path => path === '/api/settings/get').length;
    expect(reads()).toBe(2);
    await readNames({ bindingReadback: key });
    expect(reads()).toBe(change === 'none' ? 2 : 3);
    await readNames({ bindingReadback: key });
    expect(reads()).toBe(change === 'none' ? 3 : 4);
  });

  it.each(['direct', 'apply'])('refuses a stale %s tab before Helper can overwrite another card', async (path) => {
    const disk = file();
    const a = settingsTab(disk, 'A');
    const b = settingsTab(disk, 'B');
    await b.bind(b.writers());

    await expect(a.bind(a.writers(path))).rejects.toMatchObject(refusedBy('working-copy-diverged', 'binding-pre-setter'));
    expect(a.setRows).not.toHaveBeenCalled();
    expect(a.host.requestPaths()).not.toContain('/api/settings/save');
    const rows = await a.saved();
    expect(rows?.find(row => row.name === 'A')).toBeUndefined();
    expect(rows?.find(row => row.name === 'B')?.extraBooks).toEqual(['Book B']);
  });

  it('serializes simultaneous direct and apply bindings through persisted confirmation', async () => {
    const disk = file();
    const a = settingsTab(disk, 'A');
    const b = settingsTab(disk, 'B');
    // Neither tab claims the write before both have prepared it and read the file.
    const bothRead = gate();
    const tabs = [a, b];
    const read = new Set<typeof a>();
    for (const tab of tabs) {
      const respond = tab.host.hooks.respond!;
      tab.host.hooks.respond = async request => {
        const snapshot = await respond(request);
        if (request.pathname === '/api/settings/get') {
          read.add(tab);
          if (read.size === tabs.length) bothRead.open();
          await bothRead.promise;
        }
        return snapshot!;
      };
    }
    const first = settle(a.bind(a.writers()));
    const second = settle(b.bind(b.writers('apply')));
    const outcomes = await Promise.all([first, second]);
    const winnerIndex = outcomes.findIndex(result => Object.hasOwn(result as object, 'value'));
    const loserIndex = 1 - winnerIndex;
    // Both read the same saved links, so the write claim decides, not a changed target.
    expect(outcomes[loserIndex]).toMatchObject({ error: refusedBy('write-claim-superseded', 'binding-claim') });
    const loser = tabs[loserIndex]!;
    expect(loser.setRows).not.toHaveBeenCalled();
    expect(loser.host.requestPaths()).not.toContain('/api/settings/save');
    const name = winnerIndex === 0 ? 'A' : 'B';
    expect(await loser.saved()).toEqual([{ name, extraBooks: ['Book ' + name] }]);
    const refreshed = settingsTab(disk, winnerIndex === 0 ? 'B' : 'A');
    await refreshed.bind(refreshed.writers());
    expect((await refreshed.saved())?.sort((left, right) => left.name.localeCompare(right.name)))
      .toEqual([{ name: 'A', extraBooks: ['Book A'] }, { name: 'B', extraBooks: ['Book B'] }]);

  });

  it.each([
    { revisionAware: true, conditional: true, admitted: true, checkpoint: null },
    { revisionAware: true, conditional: false, admitted: false, checkpoint: 'settings-admission' },
    { revisionAware: false, conditional: true, admitted: false, checkpoint: 'settings-pre-setter' },
  ])('admits a queued binding with revision-aware host=$revisionAware and conditional predecessor=$conditional',
    async ({ revisionAware, conditional, admitted, checkpoint }) => {
      const disk = file();
      const tab = settingsTab(disk, 'A');
      const respond = tab.host.hooks.respond!;
      tab.host.hooks.respond = request => request.pathname === '/api/settings/get' && revisionAware
        ? jsonResponse({ world_names: [], settings: disk.json, tauritavern_settings_revision: { token: 'base' } })
        : respond(request);
      const writers = tab.writers();
      const hold = gate();
      tab.holdDelivery(hold.promise);
      const previous = tab.host.window.fetch('/api/settings/save', {
        method: 'POST', headers: conditional ? { 'X-TauriTavern-Settings-Revision': '{"token":"base"}' } : {},
        body: disk.json,
      });
      const queued = gate();
      tab.host.context.saveSettingsDebounced = () => { queued.open(); void previous.then(() => tab.save(undefined, '{"token":"next"}')); };
      const binding = settle(tab.bind(writers));
      try {
        if (admitted) await queued.promise;
        else {
          expect(await binding).toMatchObject({ error: refusedBy('settings-save-pending', checkpoint!) });
          expect(tab.setRows).not.toHaveBeenCalled();
        }
      } finally { hold.open(); await previous; }
      if (admitted) {
        expect(await binding).toEqual({ value: undefined });
        expect(await tab.saved()).toEqual([{ name: 'A', extraBooks: ['Book A'] }]);
      }
    });

  it('fences a dispatched save across owner recreation and admits a retry after delivery', async () => {
    const tab = settingsTab(file(), 'A');
    tab.writers();
    const delivery = gate();
    tab.holdDelivery(delivery.promise);
    const old = tab.save();
    const writers = tab.writers('apply');
    await expect(tab.bind(writers)).rejects.toMatchObject(refusedBy('settings-save-pending', 'settings-admission'));
    expect(tab.setRows).not.toHaveBeenCalled();

    delivery.open();
    await old;
    await tab.bind(writers);
    expect(await tab.saved()).toEqual([{ name: 'A', extraBooks: ['Book A'] }]);
    expect(tab.host.requestPaths().filter(path => path === '/api/settings/save')).toHaveLength(2);
  });

  it.each([false, true])('rechecks all links after a settings save crosses admission (links changed: %s)', async changed => {
    const tab = settingsTab(file(), 'A');
    const writers = tab.writers();
    const respond = tab.host.hooks.respond!;
    const delivery = gate();
    const started = gate();
    tab.holdDelivery(delivery.promise);
    let old!: Promise<void>;
    tab.host.hooks.respond = async request => {
      const response = respond(request);
      if (request.pathname === '/api/settings/get') {
        tab.host.hooks.respond = respond;
        if (changed) tab.live.charLore = [{ name: 'B', extraBooks: ['Private notes'] }];
        old = tab.save();
        started.open();
      }
      return response!;
    };
    const binding = settle(tab.bind(writers));
    await started.promise;
    delivery.open();
    await old;
    if (changed) {
      expect(await binding).toMatchObject({ error: refusedBy('persisted-target-changed', 'binding-settings-refresh') });
      expect(tab.setRows).not.toHaveBeenCalled();
      expect(await tab.saved()).toEqual([{ name: 'B', extraBooks: ['Private notes'] }]);
    } else {
      expect(await binding).toEqual({ value: undefined });
      expect(await tab.saved()).toEqual([{ name: 'A', extraBooks: ['Book A'] }]);
    }
  });

  it('refuses continuing settings churn without replaying the setter', async () => {
    const tab = settingsTab(file(), 'A');
    const respond = tab.host.hooks.respond!;
    tab.host.hooks.respond = async request => {
      const response = respond(request);
      if (request.pathname === '/api/settings/get') await tab.save();
      return response!;
    };
    await expect(tab.bind(tab.writers())).rejects.toMatchObject(refusedBy('settings-changed', 'settings-pre-setter'));
    expect(tab.setRows).not.toHaveBeenCalled();
  });

  it('uses a revision-aware host even when IndexedDB refuses to open', async () => {
    const disk = file();
    vi.spyOn(disk.indexedDB, 'open').mockImplementation(() => { throw new DOMException('Denied', 'SecurityError'); });
    const tab = settingsTab(disk, 'A');
    const respond = tab.host.hooks.respond!;
    tab.host.hooks.respond = request => request.pathname === '/api/settings/get'
      ? jsonResponse({ world_names: [], settings: disk.json, tauritavern_settings_revision: { token: 'base' } })
      : respond(request);
    tab.host.context.saveSettingsDebounced = () => { void tab.save(undefined, '{"token":"base"}'); };
    await tab.bind(tab.writers());
    expect(await tab.saved()).toEqual([{ name: 'A', extraBooks: ['Book A'] }]);
  });

  it('refuses a stock host binding when the page offers no storage to claim the write', async () => {
    const tab = settingsTab({ ...file(), indexedDB: undefined as unknown as IDBFactory }, 'A');
    await expect(tab.bind(tab.writers())).rejects.toMatchObject(
      refusedBy('exclusive-write-unavailable', 'binding-settings-read'),
    );
    expect(tab.setRows).not.toHaveBeenCalled();
    expect(tab.host.requestPaths()).not.toContain('/api/settings/save');
  });

  it('keeps a lost settings response indeterminate on a later binding attempt', async () => {
    const tab = settingsTab(file(), 'A');
    const writers = tab.writers();
    const respond = tab.host.hooks.respond!;
    tab.host.hooks.respond = request => {
      if (request.pathname === '/api/settings/save') throw new TypeError('Connection lost');
      return respond(request);
    };
    await expect(tab.save()).rejects.toThrow(TypeError);
    // Unlike a save still in flight, only a Tavern reload ends this one.
    await expect(tab.bind(writers)).rejects.toMatchObject(refusedBy('settings-save-indeterminate', 'settings-admission'));
    expect(tab.setRows).not.toHaveBeenCalled();
  });

  it('requires the saved settings to preserve the other rows even when the current row matches', async () => {
    const disk = { indexedDB: new IDBFactory(), json: JSON.stringify({ world_info_settings: {
      world_info: { charLore: [{ name: 'B', extraBooks: ['Private notes'] }] },
    } }) };
    const tab = settingsTab(disk, 'A');
    const respond = tab.host.hooks.respond!;
    tab.host.hooks.respond = request => {
      if (request.pathname === '/api/settings/save') {
        const snapshot = request.body as SettingsFile;
        snapshot.world_info_settings.world_info.charLore = snapshot.world_info_settings.world_info.charLore?.filter(row => row.name === 'A');
      }
      return respond(request);
    };
    const failure = expect(tab.bind(tab.writers())).rejects.toMatchObject({ reason: 'readback-mismatch' });
    await vi.waitFor(() => expect(tab.setRows).toHaveBeenCalledOnce());
    clock.advance(HOST_READ_TIMEOUT_MS);
    await failure;
    expect(await tab.saved()).toEqual([{ name: 'A', extraBooks: ['Book A'] }]);
  });

  it('refuses before Helper while an earlier stock snapshot is compressed and admits a retry after its acknowledgement', async () => {
    const tab = settingsTab(file(), 'A');
    const writers = tab.writers();
    const hold = gate();
    const old = tab.save(hold.promise);
    try {
      await expect(tab.bind(writers)).rejects.toMatchObject(refusedBy('settings-save-compressing', 'settings-pre-setter'));
      expect(tab.setRows).not.toHaveBeenCalled();
      expect(tab.host.requestPaths()).not.toContain('/api/settings/save');
    } finally { hold.open(); await old; }
    await tab.bind(writers);
    expect(await tab.saved()).toEqual([{ name: 'A', extraBooks: ['Book A'] }]);
  });

  it('does not block a binding when an extension serializes a shallow settings copy without a POST', async () => {
    const tab = settingsTab(file(), 'A');
    const writers = tab.writers();
    await tab.save();
    const savedRequests = tab.host.requestPaths().filter(path => path === '/api/settings/save').length;
    JSON.stringify({ ...tab.script.settings });
    await tab.bind(writers);
    expect(tab.host.requestPaths().filter(path => path === '/api/settings/save')).toHaveLength(savedRequests + 1);
    expect(await tab.saved()).toEqual([{ name: 'A', extraBooks: ['Book A'] }]);
  });

  it.each([403, 413])('retires the actual refused save (%i) and admits a new binding', async status => {
    const tab = settingsTab(file(), 'A');
    const writers = tab.writers();
    const respond = tab.host.hooks.respond!;
    tab.host.hooks.respond = request => request.pathname === '/api/settings/save' ? { ok: false, status } : respond(request);
    await expect(tab.save(Promise.resolve())).rejects.toThrow('Settings save failed: ' + status);
    tab.host.hooks.respond = respond;
    await tab.bind(writers);
    expect(await tab.saved()).toEqual([{ name: 'A', extraBooks: ['Book A'] }]);
  });

  it.each(['refused', 'lost'])('keeps ownership in step with a submitted Workshop save whose response was %s', async outcome => {
    const disk = file();
    const a = settingsTab(disk, 'A');
    const respond = a.host.hooks.respond!;
    a.host.hooks.respond = request => {
      if (request.pathname !== '/api/settings/save') return respond(request);
      if (outcome === 'lost') throw new TypeError('Response lost');
      return { ok: false, status: 403 };
    };
    a.host.context.saveSettingsDebounced = () => { void a.save().catch(() => {}); };
    const first = settle(a.bind(a.writers()));
    await vi.waitFor(() => expect(a.host.requestPaths()).toContain('/api/settings/save'));
    clock.advance(HOST_READ_TIMEOUT_MS);
    expect(await first).toMatchObject({ error: { reason: 'readback-mismatch' } });
    const fresh = settingsTab(disk, 'B');
    const attempt = fresh.bind(fresh.writers('apply'));
    if (outcome === 'lost') {
      await expect(attempt).rejects.toMatchObject(refusedBy('write-claim-unconfirmed', 'binding-claim'));
      expect(fresh.setRows).not.toHaveBeenCalled();
      // A later read proves that the original POST reached the settings file.
      disk.json = JSON.stringify({ world_info_settings: { world_info: {
        charLore: [{ name: 'A', extraBooks: ['Book A'] }],
      } } });
      const reloaded = settingsTab(disk, 'B');
      await reloaded.bind(reloaded.writers());
      expect(await reloaded.saved()).toEqual([{ name: 'A', extraBooks: ['Book A'] }, { name: 'B', extraBooks: ['Book B'] }]);
    } else {
      await attempt;
      expect(await fresh.saved()).toEqual([{ name: 'B', extraBooks: ['Book B'] }]);
    }
  });

  it.each(['debounce', 'delivery'])('blocks other tabs when settings time out during %s until a fresh read confirms the save', async phase => {
    const disk = file();
    const a = settingsTab(disk, 'A');
    const b = settingsTab(disk, 'B');
    const hold = gate();
    const scheduled = gate();
    if (phase === 'delivery') a.holdDelivery(hold.promise);
    let native!: Promise<void>;
    a.host.context.saveSettingsDebounced = () => {
      native = phase === 'debounce' ? hold.promise.then(() => a.save()) : a.save();
      scheduled.open();
    };
    try {
      const first = settle(a.bind(a.writers()));
      await scheduled.promise;
      clock.advance(HOST_READ_TIMEOUT_MS);
      expect(await first).toMatchObject({ error: { reason: 'readback-mismatch' } });
      await expect(b.bind(b.writers('apply'))).rejects.toMatchObject(refusedBy('write-claim-unconfirmed', 'binding-claim'));
      expect(b.setRows).not.toHaveBeenCalled();
      expect(b.host.requestPaths()).not.toContain('/api/settings/save');
    } finally { hold.open(); await native; }
    expect(await a.saved()).toEqual([{ name: 'A', extraBooks: ['Book A'] }]);
    const refreshed = settingsTab(disk, 'B');
    await refreshed.bind(refreshed.writers('apply'));
    expect(await refreshed.saved()).toEqual([{ name: 'A', extraBooks: ['Book A'] }, { name: 'B', extraBooks: ['Book B'] }]);
  });

});

afterEach(() => {
  document.body.replaceChildren();
});

describe('Workshop apply Worldbook submissions', () => {
  it.each([
    ['invalid JSON', '{', 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED'],
    ['invalid book shape', '[]', 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT'],
    ['missing UID', canonicalizeJson({ entries: {} }), 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT'],
    ['duplicate UID', canonicalizeJson({ entries: { a: { uid: 7 }, b: { uid: 7 } } }), 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT'],
    ['stale switch', canonicalizeJson({ entries: { a: { uid: 7, disable: true } } }), 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT'],
  ])('rejects primary preflight raw with %s before submission', async (_label, raw, code) => {
    const host = ownerHost();
    const writers = writersOf(host, 'apply');

    await expect(writers.setWorkshopWorldbookEntriesEnabled!(
      'Primary', [{ uid: 7, expectedEnabled: true, enabled: false }], raw,
    )).rejects.toMatchObject({ code });
    expect(host.writes).toEqual([]);
    expect(host.requests).toEqual([]);
  });

  it('fails before submitting a write when the host Worldbook module is unavailable', async () => {
    const host = ownerHost();
    const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, async () => ({}));
    const writers = operations(bridge.applyWorldbookWrites);
    await expect(writers.createOrReplaceWorldbook!('Managed', [], {}, null)).rejects.toMatchObject(NOT_SUBMITTED);
    expect(host.requestPaths()).toEqual(['/api/settings/get']);
  });

  it('holds a timed-out edit until it reaches disk, then keeps the next confirmed revision', async () => {
    const name = 'Managed';
    const original = { entries: { 1: persistedWorldbookEntry() } };
    const host = worldbookHost(name, original);
    host.worldInfoCache.set(name, original);
    const adapter = adapterOf(ownerBridge(host));
    const before = await runPromise(adapter.readWorldbook(name));
    let commit!: () => void;
    host.hooks.respond = (request) => {
      if (request.pathname !== '/api/worldinfo/edit') return undefined;
      host.hooks.respond = undefined;
      return new Promise((resolve) => { commit = () => resolve(jsonResponse(host.persisted(request))); });
    };
    const writer = createApplyWriter(() => true, clock.port);
    const terminal = runPromise(writer.write('managed-worldbook', (guard) => adapter.replaceWorldbook(name, before, [], guard)))
      .catch((error: unknown) => error);

    await vi.waitFor(() => expect(host.writesOf('editWorldbook')).toHaveLength(1));
    clock.advance(HOST_WRITE_TIMEOUT_MS);
    expect(await terminal).toMatchObject({ reason: 'host-operation-timeout' });
    expect(writer.state.writes).toMatchObject([{ target: 'managed-worldbook', outcome: 'unknown' }]);
    expect(host.server.worldbooks.get(name)).toEqual(original);
    await expect(runPromise(writer.write('managed-worldbook', (guard) => adapter.replaceWorldbook(name, before, [], guard))))
      .rejects.toBeInstanceOf(TypeError);
    expect(host.writesOf('editWorldbook')).toHaveLength(1);

    commit();
    await writer.state.pendingWrite;
    const first = await runPromise(adapter.readWorldbook(name));
    expect(first.entries).toEqual([]);
    const second = [{ ...before.entries[0]!, content: 'Confirmed second revision' }];
    await runPromise(adapter.replaceWorldbook(name, first, second));
    expect((await runPromise(adapter.readWorldbook(name))).entries).toMatchObject([{ content: 'Confirmed second revision' }]);
    expect(host.worldInfoCache.get(name)).toEqual(host.server.worldbooks.get(name));
  });

  it('refuses a first submission once the write budget elapsed, before its timer callback runs', async () => {
    const name = 'Managed';
    const original = { entries: { 1: persistedWorldbookEntry() } };
    const host = worldbookHost(name, original);
    host.worldInfoCache.set(name, original);
    const adapter = legacyOwnerAdapter(ownerBridge(host));
    const before = await runPromise(adapter.readWorldbook(name));
    // A blocked page resumes the write's own task first: the clock passed the
    // deadline, but the expired timer's callback is still queued behind it.
    let blockedFor = 0;
    const timers = { ...clock.port, now: () => clock.port.now() + blockedFor };
    host.hooks.respond = (request) => {
      if (request.pathname === '/api/worldinfo/get') blockedFor = HOST_WRITE_TIMEOUT_MS;
      return undefined;
    };
    const writer = createApplyWriter(() => true, timers);

    const failure = await runPromise(writer.write('managed-worldbook', (guard) => adapter.replaceWorldbook(name, before, [], guard)))
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({ submission: 'not-submitted' });
    expect(writer.state).toMatchObject({ mutated: false, pendingWrite: undefined });
    expect(writer.state.writes).toMatchObject([{ target: 'managed-worldbook', outcome: 'not-submitted' }]);
    expect(host.writesOf('editWorldbook')).toEqual([]);
    expect(host.server.worldbooks.get(name)).toEqual(original);
    // The write ended at its own check; no second timer or retry remains.
    expect(clock.pending()).toBe(0);
  });

  it('keeps a confirmed revision when an older native save of the same bytes runs later', async () => {
    const host = worldbookHost('Managed', { entries: { 1: persistedWorldbookEntry({ content: 'A' }) } });
    // The native editor saved its unchanged working copy; that save still waits in the debounce.
    await host.saveWorldInfo('Managed', await host.loadWorldInfo('Managed'));
    const adapter = adapterOf(ownerBridge(host));
    const captured = await runPromise(adapter.readWorldbook('Managed'));
    await runPromise(adapter.replaceWorldbook('Managed', captured, [{ ...captured.entries[0]!, content: 'B' }]));
    expect((await runPromise(adapter.readWorldbook('Managed'))).entries).toMatchObject([{ content: 'B' }]);

    clock.advance(NATIVE_WORLDBOOK_SAVE_DELAY_MS);
    await host.saveWorldInfo.debounced();
    expect(host.writesOf('editWorldbook')).toHaveLength(2);
    expect((await runPromise(adapter.readWorldbook('Managed'))).entries).toMatchObject([{ content: 'B' }]);
    expect(host.worldInfoCache.get('Managed')).toEqual(host.server.worldbooks.get('Managed'));
  });

  it('keeps the Workshop revision and the save of another book that displaced a queued save of this one', async () => {
    const host = worldbookHost('Managed', { entries: { 1: persistedWorldbookEntry({ content: 'A' }) } });
    const other = { entries: { 2: persistedWorldbookEntry({ uid: 2, content: 'Other edit' }) } };
    await host.saveWorldInfo('Managed', await host.loadWorldInfo('Managed'));
    // SillyTavern debounces every book through one timer.
    await host.saveWorldInfo('Other', other);
    const adapter = adapterOf(ownerBridge(host));
    const captured = await runPromise(adapter.readWorldbook('Managed'));
    await runPromise(adapter.replaceWorldbook('Managed', captured, [{ ...captured.entries[0]!, content: 'B' }]));
    clock.advance(NATIVE_WORLDBOOK_SAVE_DELAY_MS);
    await host.saveWorldInfo.debounced();

    expect(host.server.worldbooks.get('Managed')).toMatchObject({ entries: { 1: { content: 'B' } } });
    expect(host.server.worldbooks.get('Other')).toEqual(other);
  });

  it.each(['succeeds', 'loses its response'])(
    'keeps the revision a native save posted during a timed-out edit that later %s',
    async (late) => {
      const host = worldbookHost('Managed', { entries: { 1: persistedWorldbookEntry({ content: 'A' }) } });
      const shown = await host.loadWorldInfo('Managed');
      await host.saveWorldInfo('Managed', shown);
      const adapter = adapterOf(ownerBridge(host));
      const captured = await runPromise(adapter.readWorldbook('Managed'));
      let settle!: () => void;
      host.hooks.respond = (request) => {
        if (request.pathname !== '/api/worldinfo/edit') return undefined;
        host.hooks.respond = undefined;
        const answer = jsonResponse(host.persisted(request));
        return new Promise((resolve, reject) => {
          settle = late === 'succeeds' ? () => resolve(answer) : () => reject(new TypeError('Failed to fetch'));
        });
      };
      const writer = createApplyWriter(() => true, clock.port);
      const terminal = runPromise(writer.write('managed-worldbook', (guard) => adapter.replaceWorldbook(
        'Managed', captured, [{ ...captured.entries[0]!, content: 'B' }], guard,
      ))).catch((error: unknown) => error);
      await vi.waitFor(() => expect(host.writesOf('editWorldbook')).toHaveLength(1));
      // The queued native save posts while the Workshop edit is in flight.
      clock.advance(NATIVE_WORLDBOOK_SAVE_DELAY_MS);
      await host.saveWorldInfo.debounced();
      clock.advance(HOST_WRITE_TIMEOUT_MS - NATIVE_WORLDBOOK_SAVE_DELAY_MS);
      expect(await terminal).toMatchObject({ reason: 'host-operation-timeout' });
      settle();
      await writer.state.pendingWrite?.catch(() => undefined);
      // The editor saves its working copy again.
      await host.saveWorldInfo('Managed', shown);
      clock.advance(NATIVE_WORLDBOOK_SAVE_DELAY_MS);
      await host.saveWorldInfo.debounced();

      expect(host.server.worldbooks.get('Managed')).toMatchObject({ entries: { 1: { content: 'B' } } });
      expect(host.worldInfoCache.get('Managed')).toEqual(host.server.worldbooks.get('Managed'));
    },
  );

  it('replaces an absent-file cache placeholder after creating the book', async () => {
    const host = ownerHost();
    // SillyTavern caches this response when /api/worldinfo/get reads a missing file.
    host.worldInfoCache.set('Managed', { entries: {} });
    await writersOf(host, 'apply').createOrReplaceWorldbook!('Managed', [projectedWorldbookEntry()], {}, null);

    const persisted = host.server.worldbooks.get('Managed');
    expect(persisted).toMatchObject({ entries: { 1: { content: 'Persisted content' } } });
    expect(host.worldInfoCache.get('Managed')).toEqual(persisted);
  });

  it('refuses to create over an unsaved working copy', async () => {
    const host = ownerHost();
    host.worldInfoCache.set('Managed', { entries: { 1: persistedWorldbookEntry() } });
    await expect(writersOf(host, 'apply').createOrReplaceWorldbook!('Managed', [], {}, null))
      .rejects.toMatchObject(MUTATION_CONFLICT);
    expect(host.server.worldbooks.has('Managed')).toBe(false);
  });

  it('leaves the new book list refresh to binding instead of racing it with a background reload', async () => {
    const host = bindingsHost();
    host.page.listedWorldbooks = ['Existing'];
    const reload = vi.fn(async () => {
      host.page.listedWorldbooks = ['Existing', ...host.server.worldbooks.keys()];
    });
    host.hooks.reloadWorldbookList = reload;
    const writers = writersOf(host, 'apply');

    await writers.createOrReplaceWorldbook!('Managed', [], {}, null);
    expect(reload).not.toHaveBeenCalled();
    await rebind(writers);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(host.persistedAdditional()).toEqual(targetBindings.additional);
  });

  it('resolves standalone creation without waiting on a failing or stalled host list refresh', async () => {
    const host = ownerHost();
    host.hooks.reloadWorldbookList = async () => { throw new Error('List unavailable'); };
    await expect(writersOf(host, 'historical').createOrReplaceWorldbook!('Managed', [], {}, null)).resolves.toBe(true);
    expect(host.server.worldbooks.get('Managed')).toEqual({ entries: {} });

    const stalled = ownerHost();
    delete stalled.globals.getWorldbookNames;
    let releaseList!: () => void;
    stalled.hooks.reloadWorldbookList = () => new Promise<void>((resolve) => { releaseList = resolve; });
    try {
      await expect(writersOf(stalled, 'apply').createOrReplaceWorldbook!('Managed', [], {}, null)).resolves.toBe(true);
      expect(releaseList).toBeDefined();
      expect(stalled.server.worldbooks.get('Managed')).toEqual({ entries: {} });
    } finally {
      releaseList?.();
    }
  });

  it.each(['MANAGED', 'Mánaged'])('refuses to create Managed over the existing file %s', async (existingName) => {
    const host = ownerHost();
    const original = { entries: { 1: persistedWorldbookEntry() } };
    host.server.worldbooks.set(existingName, original);
    host.page.listedWorldbooks = [];

    await expect(writersOf(host, 'apply').createOrReplaceWorldbook!('Managed', [], {}, null))
      .rejects.toMatchObject(MUTATION_CONFLICT);
    expect(host.requestPaths()).toEqual(['/api/settings/get']);
    expect([...host.server.worldbooks]).toEqual([[existingName, original]]);
  });

  it('replaces the managed book with one complete edit even when the page list is stale', async () => {
    const host = ownerHost();
    const before = { entries: { 1: persistedWorldbookEntry({ content: 'old' }) }, metadata: { value: null } };
    host.server.worldbooks.set('Managed', before);
    host.worldInfoCache.set('Managed', { ...before, metadata: { value: NaN, draft: undefined } });
    host.page.listedWorldbooks = [];
    const writer = writersOf(host, 'apply');
    await expect(writer.createOrReplaceWorldbook!(
      'Managed', [projectedWorldbookEntry({ content: 'new' })], { render: 'debounced' }, canonicalizeJson(before),
    )).resolves.toBe(false);
    expect(host.requestPaths()).toEqual(['/api/worldinfo/edit']);
    const saved = host.server.worldbooks.get('Managed');
    expect(saved).toMatchObject({ entries: { 1: { content: 'new' } }, metadata: { value: null } });
    expect(host.worldInfoCache.get('Managed')).toEqual(saved);
  });

  it.each([
    {
      // getWorldEntry's noSave inputs: an empty timed effect reads as 0 and the hidden memo toggle is on.
      outcome: 'replaces', change: 'initializes the entry drawer',
      view: (entry: Record<string, unknown>) => Object.assign(entry, { sticky: 0, cooldown: 0, delay: 0, addMemo: true }),
      settled: { value: false }, persisted: 'new', cached: 'new',
    },
    {
      outcome: 'refuses', change: 'stages a local edit',
      view: (entry: Record<string, unknown>) => Object.assign(entry, { content: 'edited in Tavern' }),
      settled: {
        error: {
          ...MUTATION_CONFLICT,
          conflict: 'cache-diverged',
          cacheConflict: {
            status: 'recorded',
            entryCounts: { cached: 1, expected: 1 },
            differences: [{ scope: 'entry', change: 'changed', uid: 1, field: 'content' }],
            truncated: false,
          },
        },
      },
      persisted: 'old', cached: 'edited in Tavern',
    },
  ])('$outcome a cold-loaded book after the native editor $change', async ({ view, settled, persisted, cached }) => {
    const before = { entries: { 1: persistedWorldbookEntry({ content: 'old' }) } };
    const host = worldbookHost('Managed', before);
    // A cold load caches the very document it gives the editor.
    const shown = await host.loadWorldInfo('Managed') as { entries: Record<string, Record<string, unknown>> };
    view(shown.entries[1]!);

    await expect(settle(writersOf(host, 'apply').createOrReplaceWorldbook!(
      'Managed', [projectedWorldbookEntry({ content: 'new' })], { render: 'debounced' }, canonicalizeJson(before),
    ))).resolves.toMatchObject(settled);
    expect(host.server.worldbooks.get('Managed')).toMatchObject({ entries: { 1: { content: persisted } } });
    expect(host.worldInfoCache.get('Managed')).toMatchObject({ entries: { 1: { content: cached } } });
  });

  it('checks the Worldbook cache read-only in preflight with the same tolerance and conflict evidence', async () => {
    const before = { entries: { 1: persistedWorldbookEntry({ content: 'old', triggers: ['swipe', 'normal'] }) } };
    const host = worldbookHost('Managed', before);
    const writers = writersOf(host, 'apply');
    const fingerprint = canonicalizeJson(before);

    // Cold cache passes without writing.
    await expect(writers.checkWorldbookCache!('Managed', fingerprint)).resolves.toBeUndefined();
    // Editor-normalized working copy passes.
    const shown = await host.loadWorldInfo('Managed') as { entries: Record<string, Record<string, unknown>> };
    shown.entries[1]!.triggers = ['normal', 'swipe'];
    await expect(writers.checkWorldbookCache!('Managed', fingerprint)).resolves.toBeUndefined();
    // Stale/extra entry in cache refuses with bounded UID/side evidence and zero edits.
    shown.entries[2] = persistedWorldbookEntry({ uid: 2, content: 'stale extra entry' });
    await expect(settle(writers.checkWorldbookCache!('Managed', fingerprint))).resolves.toMatchObject({
      error: {
        ...MUTATION_CONFLICT,
        conflict: 'cache-diverged',
        cacheConflict: {
          status: 'recorded',
          entryCounts: { cached: 2, expected: 1 },
          differences: [{ scope: 'entry', change: 'cached-only', uid: 2 }],
          truncated: false,
        },
      },
    });
    expect(host.writesOf('editWorldbook')).toEqual([]);
  });

  it.each([
    { field: 'useProbability', fields: { useProbability: false, probability: 17 } },
    { field: 'selective', fields: { constant: false, vectorized: true, selective: false, key: ['red'], keysecondary: ['blue'] } },
  ])('refuses a queued native $field change in preflight and before the TauriTavern flush', async ({ field, fields }) => {
    const stored = persistedWorldbookEntry(fields);
    const before = { entries: { 1: stored } };
    const host = worldbookHost('Managed', before);
    const queued = { entries: { 1: { ...stored, [field]: true } } };
    const flushWorldInfoSaves = vi.fn(async () => { host.server.worldbooks.set('Managed', queued); });
    const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, async () => ({
      ...await host.loadWorldInfoModule(), flushWorldInfoSaves,
    }));
    const writers = operations(bridge.applyWorldbookWrites);
    const raw = canonicalizeJson(before);
    const target = await operations(bridge).getWorldbook!('Managed');
    host.worldInfoCache.set('Managed', queued);
    const conflict = {
      ...MUTATION_CONFLICT, conflict: 'cache-diverged',
      cacheConflict: { differences: [{ scope: 'entry', uid: 1, field }] },
    };

    await expect(writers.checkWorldbookCache!('Managed', raw)).rejects.toMatchObject(conflict);
    await expect(writers.createOrReplaceWorldbook!(
      'Managed', target, { render: 'debounced' }, raw,
    )).rejects.toMatchObject(conflict);
    expect(flushWorldInfoSaves).not.toHaveBeenCalled();
    expect(host.requestPaths()).not.toContain('/api/worldinfo/edit');
  });

  function delayNativeRead(host: OwnerHost, name: string) {
    let respond!: () => void;
    host.hooks.respond = (request) => {
      if (request.pathname !== '/api/worldinfo/get') return undefined;
      host.hooks.respond = undefined;
      const response = jsonResponse(host.persisted(request));
      return new Promise((resolve) => { respond = () => resolve(response); });
    };
    const pending = host.loadWorldInfo(name);
    return async () => {
      respond();
      return await pending as { entries: Record<string, Record<string, unknown>> };
    };
  }

  it('admits a late native read in primary switch preflight and submission with JSON.stringify fingerprints', async () => {
    const before = { entries: { 1: { uid: 1, disable: false } } };
    const host = worldbookHost('Primary', before);
    const finishRead = delayNativeRead(host, 'Primary');
    const writers = writersOf(host, 'apply');
    const toggle = (enabled: boolean, raw: unknown) => writers.setWorkshopWorldbookEntriesEnabled!(
      'Primary', [{ uid: 1, expectedEnabled: !enabled, enabled }], JSON.stringify(raw),
    );
    await toggle(false, before);
    const written = host.server.worldbooks.get('Primary');
    await finishRead();
    expect(host.worldInfoCache.get('Primary')).toEqual(before);

    await writers.checkWorldbookCache!('Primary', JSON.stringify(written));
    await toggle(true, written);
    expect(host.writesOf('editWorldbook')).toHaveLength(2);
    expect(host.server.worldbooks.get('Primary')).toEqual(before);
  });

  it.each([
    ['primary switch', 'setWorkshopWorldbookEntriesEnabled'],
    ['in-place rewrite', 'rewriteWorkshopWorldbookEntries'],
  ] as const)('parses a captured %s fingerprint once for target, history and an identical cache', async (_label, writer) => {
    const before = { hostOnly: { revision: 1 }, entries: { 1: persistedWorldbookEntry({ uid: 1, content: 'x'.repeat(4_096) }) } };
    const host = worldbookHost('Primary', before);
    host.worldInfoCache.set('Primary', structuredClone(before));
    const fingerprint = JSON.stringify(before);
    const writers = writersOf(host, 'apply');
    const parse = vi.spyOn(JSON, 'parse');
    try {
      await writers[writer]!('Primary', [{ uid: 1, expectedEnabled: true, enabled: false }], fingerprint);
      expect(parse.mock.calls.filter(([raw]) => raw === fingerprint)).toHaveLength(1);
    } finally {
      parse.mockRestore();
    }
    expect(host.server.worldbooks.get('Primary')).toEqual({
      ...before, entries: { 1: { ...before.entries[1], disable: true } },
    });
    // The history still lets a late read of the replaced revision pass.
    host.worldInfoCache.set('Primary', structuredClone(before));
    await expect(writers.checkWorldbookCache!('Primary', JSON.stringify(host.server.worldbooks.get('Primary'))))
      .resolves.toBeUndefined();
  });

  it('allows an unchanged late large entry across bridges but rejects an edit to its last character', async () => {
    const prefix = '初雪😀\r\n'.repeat(2_000);
    const before = { entries: { 1: { uid: 1, disable: false, content: prefix + 'a' } } };
    const host = worldbookHost('Primary', before);
    const finishRead = delayNativeRead(host, 'Primary');
    await writersOf(host, 'apply').setWorkshopWorldbookEntriesEnabled!(
      'Primary', [{ uid: 1, expectedEnabled: true, enabled: false }], JSON.stringify(before),
    );
    const written = JSON.stringify(host.server.worldbooks.get('Primary'));
    const shown = await finishRead();
    const next = writersOf(host, 'apply');
    await expect(next.checkWorldbookCache!('Primary', written)).resolves.toBeUndefined();

    shown.entries[1]!.content = prefix + 'b';
    await expect(next.checkWorldbookCache!('Primary', written)).rejects.toMatchObject({
      conflict: 'cache-diverged',
      cacheConflict: { baseline: 'superseded', differences: [{ scope: 'entry', uid: 1, field: 'content' }] },
    });
  });

  it('does not admit a stale read against a double-encoded precondition', async () => {
    const before = { entries: {} };
    const host = worldbookHost('Managed', before);
    const writers = writersOf(host, 'apply');
    await writers.createOrReplaceWorldbook!('Managed', [projectedWorldbookEntry()], {}, JSON.stringify(before));
    host.worldInfoCache.set('Managed', before);

    const fingerprint = canonicalizeJson(host.server.worldbooks.get('Managed'));
    expect(await settle(writers.checkWorldbookCache!('Managed', JSON.stringify(fingerprint)))).toMatchObject({
      error: { conflict: 'cache-diverged', cacheConflict: { differences: [{ scope: 'book', change: 'shape-mismatch' }] } },
    });
  });

  it('skips a cold cache and consults no replaced revision for a matching cache', async () => {
    const before = { entries: { 1: { uid: 1, disable: false } } };
    const host = worldbookHost('Primary', before);
    const writers = writersOf(host, 'apply');
    const replaced = canonicalizeJson(before);
    await writers.setWorkshopWorldbookEntriesEnabled!('Primary', [{ uid: 1, expectedEnabled: true, enabled: false }], replaced);
    const written = host.server.worldbooks.get('Primary') as typeof before;
    // Canonicalizing a host object with an undefined member would parse its persisted JSON.
    const baseline = { ...written, optional: undefined };
    const serialized = JSON.stringify(baseline);
    const parse = vi.spyOn(JSON, 'parse');
    try {
      host.worldInfoCache.delete('Primary');
      await writers.checkWorldbookCache!('Primary', serialized);
      await writers.checkWorldbookCache!('Primary', baseline);
      expect(parse.mock.calls.map(([raw]) => raw)).not.toContain(serialized);
      host.worldInfoCache.set('Primary', written);
      await writers.checkWorldbookCache!('Primary', baseline);
      expect(parse.mock.calls.map(([raw]) => raw)).not.toContain(replaced);
    } finally {
      parse.mockRestore();
    }
  });

  it('remembers the replaced revision when the save updates the caller\'s raw object in place', async () => {
    const before = { entries: { 1: persistedWorldbookEntry({ content: 'Before' }) } };
    const host = worldbookHost('Managed', before);
    const shown = await host.loadWorldInfo('Managed');
    const writers = writersOf(host, 'apply');
    await writers.createOrReplaceWorldbook!('Managed', [projectedWorldbookEntry({ content: 'After' })], {}, shown);
    expect(shown).toMatchObject({ entries: { 1: { content: 'After' } } });
    host.worldInfoCache.set('Managed', before);
    await expect(writers.checkWorldbookCache!('Managed', JSON.stringify(host.server.worldbooks.get('Managed')))).resolves.toBeUndefined();
  });

  it.each([
    { label: 'ordinary book', extra: {} },
    { label: 'book with an unpaired surrogate in metadata', extra: { originalData: { name: '\uD800' } } },
  ])('refuses a local edit made to a live object precondition while World Info is loading ($label)', async ({ extra }) => {
    const before = { ...extra, entries: { 1: persistedWorldbookEntry({ content: 'Before' }) } };
    const host = worldbookHost('Managed', before);
    const shown = await host.loadWorldInfo('Managed') as { entries: Record<number, Record<string, unknown>> };
    let releaseModule!: () => void;
    const waitModule = new Promise<void>((resolve) => { releaseModule = resolve; });
    const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, async () => {
      await waitModule;
      return host.loadWorldInfoModule();
    });
    const writes = bridge.applyWorldbookWrites as {
      createOrReplaceWorldbook: (name: unknown, entries: unknown, options: unknown, expected: unknown) => Promise<boolean>;
    };
    const pending = writes.createOrReplaceWorldbook('Managed', [projectedWorldbookEntry({ content: 'After' })], {}, shown);
    shown.entries[1]!.content = 'Edited while loading';
    releaseModule();
    await expect(pending).rejects.toMatchObject({
      conflict: 'cache-diverged',
      cacheConflict: { differences: [{ scope: 'entry', change: 'changed', uid: 1, field: 'content' }] },
    });
    expect(host.writesOf('editWorldbook')).toHaveLength(0);
    expect(shown.entries[1]!.content).toBe('Edited while loading');
  });

  it('snapshots a historical live object precondition before awaiting durable pre-write read', async () => {
    const before = { entries: { 1: persistedWorldbookEntry({ content: 'Before' }) } };
    const host = worldbookHost('Managed', before);
    const shown = await host.loadWorldInfo('Managed') as { entries: Record<number, Record<string, unknown>> };
    const realFetch = host.window.fetch;
    let releaseRead!: () => void;
    const waitRead = new Promise<void>((resolve) => { releaseRead = resolve; });
    host.window.fetch = async (input, init) => {
      if (String(input).endsWith('/api/worldinfo/get')) await waitRead;
      return realFetch(input, init);
    };
    const writers = writersOf(host, 'historical');
    const pending = writers.createOrReplaceWorldbook!('Managed', [projectedWorldbookEntry({ content: 'Workshop' })], {}, shown);
    // A native save updates both the live object and persisted book during the durable read.
    shown.entries[1]!.content = 'Native saved';
    host.server.worldbooks.set('Managed', structuredClone(shown));
    releaseRead();
    await expect(pending).rejects.toMatchObject({ conflict: 'target-changed' });
    expect(host.writesOf('editWorldbook')).toHaveLength(0);
    expect(host.server.worldbooks.get('Managed')).toMatchObject({ entries: { 1: { content: 'Native saved' } } });
  });

  it('retains superseded-read history across a primary switch when metadata contains an unpaired surrogate', async () => {
    const before = { originalData: { name: '\uD800' }, entries: { 1: { uid: 1, disable: false } } };
    const host = worldbookHost('Primary', before);
    const finishRead = delayNativeRead(host, 'Primary');
    const writers = writersOf(host, 'apply');
    await writers.setWorkshopWorldbookEntriesEnabled!(
      'Primary', [{ uid: 1, expectedEnabled: true, enabled: false }], JSON.stringify(before),
    );
    const written = host.server.worldbooks.get('Primary');
    await finishRead();
    expect(host.worldInfoCache.get('Primary')).toEqual(before);

    await expect(writers.checkWorldbookCache!('Primary', JSON.stringify(written))).resolves.toBeUndefined();
  });

  it('reports a cyclic historical precondition as not-submitted with zero host requests', async () => {
    const host = worldbookHost('Managed', { entries: {} });
    const cyclic: Record<string, unknown> = { entries: {} };
    cyclic.self = cyclic;
    await expect(writersOf(host, 'historical').createOrReplaceWorldbook!(
      'Managed', [projectedWorldbookEntry()], {}, cyclic,
    )).rejects.toMatchObject(NOT_SUBMITTED);
    expect(host.requestPaths()).toEqual([]);
  });

  it('reports nine local edits against the superseded revision when persistence also differs by nine switches', async () => {
    const uids = Array.from({ length: 9 }, (_, uid) => uid);
    const before = { entries: Object.fromEntries(uids.map((uid) => [uid, { uid, disable: false, content: 'Stored' }])) };
    const host = worldbookHost('Primary', before);
    const finishRead = delayNativeRead(host, 'Primary');
    const writers = writersOf(host, 'apply');
    await writers.setWorkshopWorldbookEntriesEnabled!(
      'Primary', uids.map((uid) => ({ uid, expectedEnabled: true, enabled: false })), JSON.stringify(before),
    );
    const shown = await finishRead();
    for (const uid of uids) shown.entries[uid]!.content = 'Local edit';

    await expect(writers.checkWorldbookCache!('Primary', JSON.stringify(host.server.worldbooks.get('Primary')))).rejects.toMatchObject({
      conflict: 'cache-diverged', cacheConflict: {
        baseline: 'superseded', entryCounts: { cached: 9, expected: 9 }, truncated: true,
        differences: uids.slice(0, 8).map((uid) => ({ scope: 'entry', change: 'changed', uid, field: 'content' })),
      },
    });
  });

  it.each([
    { added: 9, edits: 1, truncated: false },
    { added: 1, edits: 1, truncated: false },
    { added: 9, edits: 9, truncated: true },
  ])('locates edits to a superseded revision when the new book added $added UIDs and the cache has $edits edits', async ({ added, edits, truncated }) => {
    const before = { entries: { 1: persistedWorldbookEntry() } };
    const host = worldbookHost('Managed', before);
    const finishRead = delayNativeRead(host, 'Managed');
    const writers = writersOf(host, 'apply');
    await writers.createOrReplaceWorldbook!('Managed',
      Array.from({ length: added + 1 }, (_, index) => projectedWorldbookEntry({ uid: index + 1 })),
      {}, canonicalizeJson(before));
    const written = host.server.worldbooks.get('Managed');
    const shown = await finishRead();
    for (let i = 0; i < edits; i++) shown.entries[1]![`local${i}`] = true;

    const result = await settle(writers.createOrReplaceWorldbook!(
      'Managed', [projectedWorldbookEntry()], {}, canonicalizeJson(written),
    ));
    expect(result).toMatchObject({ error: {
      ...MUTATION_CONFLICT,
      cacheConflict: {
        baseline: 'superseded', entryCounts: { cached: 1, expected: 1 }, truncated,
        differences: expect.arrayContaining([{ scope: 'entry', uid: 1, field: 'local0', change: 'cached-only' }]),
      },
    } });
    expect(host.server.worldbooks.get('Managed')).toEqual(written);
  });

  it('stops a timed-out adapter preflight before reading a cache whose module loaded late', async () => {
    const host = ownerHost();
    const cache = new Map([['Managed', { entries: { 1: persistedWorldbookEntry() } }]]);
    const read = vi.spyOn(cache, 'get');
    let release!: () => void;
    const loading = new Promise<void>((resolve) => { release = resolve; });
    const loadModule = vi.fn(async () => {
      await loading;
      return { ...await host.loadWorldInfoModule(), worldInfoCache: cache };
    });
    const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, loadModule, { timers: clock.port });
    const writers = operations(bridge.applyWorldbookWrites);
    // The owner's check outlives the adapter's wait; the test awaits it to see where it stopped.
    let ownerCheck: Promise<unknown> | undefined;
    const adapter = adapterOf({ ...bridge, applyWorldbookWrites: { ...writers, checkWorldbookCache: (...args: unknown[]) => {
      ownerCheck = Promise.resolve(writers.checkWorldbookCache!(...args));
      return ownerCheck;
    } } });
    const result = settle(runPromise(adapter.checkWorldbookCache!('Managed', null)));
    await vi.waitFor(() => expect(loadModule).toHaveBeenCalled());
    clock.advance(HOST_READ_TIMEOUT_MS);
    expect(await result).toMatchObject({ error: { diagnostic: { reason: 'host-operation-timeout' } } });
    release();
    await settle(ownerCheck);
    expect(read).not.toHaveBeenCalled();
  });
});

describe('Workshop Tavern lifecycle bridge', () => {
  it('forwards saved Worldbook events and unsubscribes on teardown', async () => {
    const host = ownerHost();
    const changed: string[] = [];
    const subscription = ownerBridge(host).onWorldbookChanged!((name: string) => changed.push(name)) as { stop(): void };

    await host.events.emit('worldinfo_updated', 'Primary', { entries: {} });
    expect(changed).toEqual(['Primary']);
    subscription.stop();
    subscription.stop();
    await host.events.emit('worldinfo_updated', 'Primary', { entries: {} });
    expect(changed).toEqual(['Primary']);
    expect(host.events.count('worldinfo_updated')).toBe(0);
  });

  it('subscribes to chat changes until the first stop', async () => {
    const host = ownerHost();
    let changes = 0;
    const subscription = ownerBridge(host).onChatChanged!(() => { changes += 1; }) as { stop(): void };

    await host.events.emit('chat_id_changed');
    subscription.stop();
    subscription.stop();
    await host.events.emit('chat_id_changed');
    expect(changes).toBe(1);
    expect(host.events.subscribed()).toEqual([]);
  });

  describe('chat refresh after a verified apply', () => {
    /** A host on chat `chat-1` whose reloads SillyTavern announces, and SillyTavern's live save flag. */
    function chatHost() {
      const host = ownerHost();
      const page = { chatId: 'chat-1', reloads: [] as string[] };
      const script = { isChatSaving: false };
      const toasts: { message: string; options: { onclick?: () => void } }[] = [];
      host.globals.toastr = {
        warning: (message: string, _title: string, options: { onclick?: () => void }) => { toasts.push({ message, options }); },
      };
      Object.assign(host.context, {
        getCurrentChatId: () => page.chatId,
        // SillyTavern emits chat_id_changed while it re-renders the chat.
        reloadCurrentChat: async () => {
          page.reloads.push(page.chatId);
          await host.events.emit('chat_id_changed', page.chatId);
        },
      });
      const bridge = ownerBridge(host, { loadSillyTavernScript: async () => script });
      const changes: unknown[] = [];
      const subscription = bridge.onChatChanged!((id: unknown) => changes.push(id)) as { stop(): void };
      return { host, page, script, toasts, bridge, changes, subscription };
    }

    it('re-renders the current chat without announcing its own chat change', async () => {
      const { host, page, bridge, changes, subscription, toasts } = chatHost();

      await bridge.reloadWorkshopChat!('character.png');
      expect(page.reloads).toEqual(['chat-1']);
      expect(changes).toEqual([]);

      // Another card is current: nothing to re-render.
      await bridge.reloadWorkshopChat!('other.png');
      expect(page.reloads).toEqual(['chat-1']);

      // A change of chat during the reload, and any change after it, still reach listeners.
      host.context.reloadCurrentChat = async () => {
        page.chatId = 'chat-2';
        await host.events.emit('chat_id_changed', page.chatId);
      };
      await bridge.reloadWorkshopChat!('character.png');
      await host.events.emit('chat_id_changed', page.chatId);
      expect(changes).toEqual(['chat-2', 'chat-2']);
      expect(toasts).toEqual([]);
      expect(host.requests).toEqual([]);
      subscription.stop();
    });

    it('repaints only the displayed messages and updates the Regex panel without reloading the saved chat', async () => {
      const { host, page, script, bridge, changes } = chatHost();
      const display = document.implementation.createHTMLDocument();
      display.body.innerHTML = '<div id="chat"><div class="mes" mesid="7"></div></div>';
      host.globals.document = display;
      host.context.chat = Array.from({ length: 8 }, () => ({}));
      host.context.eventSource = host.events;
      host.context.extensionSettings = { character_allowed_regex: ['character.png'] };
      const redisplayChat = vi.fn();
      const panel = vi.fn();
      host.events.on('chat_id_changed', panel);
      Object.assign(script, { chat: host.context.chat, redisplayChat, eventSource: host.events });

      await bridge.reloadWorkshopChat!('character.png');
      expect(redisplayChat).toHaveBeenCalledWith({ startIndex: 7, fade: false });
      expect(panel).toHaveBeenCalledWith('chat-1');
      expect(page.reloads).toEqual([]);
      expect(changes).toEqual([]);
    });

    it('ends its own reload when it fails, and offers a reload that writes nothing', async () => {
      const { host, page, bridge, changes, subscription, toasts } = chatHost();
      const reload = host.context.reloadCurrentChat as () => Promise<void>;
      const failure = new Error('reload failed');
      host.context.reloadCurrentChat = async () => { throw failure; };

      await expect(bridge.reloadWorkshopChat!('character.png')).rejects.toBe(failure);
      await host.events.emit('chat_id_changed', page.chatId);
      expect(changes).toEqual(['chat-1']);
      expect(toasts).toEqual([{
        message: expect.stringContaining(tavernText('Changes saved, but the chat was not refreshed. Click here to refresh it so earlier messages use the new Regex rules.')),
        options: expect.objectContaining({ timeOut: 0, onclick: expect.any(Function) }),
      }]);

      host.context.reloadCurrentChat = reload;
      toasts[0]!.options.onclick!();
      await vi.waitFor(() => expect(page.reloads).toEqual(['chat-1']));
      expect(changes).toEqual(['chat-1']);
      expect(toasts).toHaveLength(1);
      expect(host.requests).toEqual([]);
      subscription.stop();
    });

    it('runs the reload SillyTavern skips after the user allows the card\'s Regexes', async () => {
      const { host, page, bridge, changes } = chatHost();
      const allowed: string[] = [];
      host.context.extensionSettings = { character_allowed_regex: allowed };
      const reload = host.context.reloadCurrentChat as () => Promise<void>;
      // The chat load's consent prompt is answered while the reload runs.
      host.context.reloadCurrentChat = async () => {
        await reload();
        if (allowed.length === 0) allowed.push('character.png');
      };

      await bridge.reloadWorkshopChat!('character.png');
      expect(page.reloads).toEqual(['chat-1', 'chat-1']);
      expect(changes).toEqual([]);

      // Consent given before: one reload.
      await bridge.reloadWorkshopChat!('character.png');
      expect(page.reloads).toHaveLength(3);
    });

    it('lets a native chat save in flight land before it reloads', async () => {
      const { page, script, bridge } = chatHost();
      script.isChatSaving = true;

      const refreshed = bridge.reloadWorkshopChat!('character.png');
      await clock.armed(100);
      clock.advance(100);
      await clock.armed(100);
      expect(page.reloads).toEqual([]);

      script.isChatSaving = false;
      clock.advance(100);
      await refreshed;
      expect(page.reloads).toEqual(['chat-1']);
    });

    it('leaves a chat the user left while a save was in flight', async () => {
      const { page, script, bridge, toasts } = chatHost();
      script.isChatSaving = true;

      const refreshed = bridge.reloadWorkshopChat!('character.png');
      await clock.armed(100);
      page.chatId = 'chat-2';
      clock.advance(100);
      await refreshed;
      expect(page.reloads).toEqual([]);
      expect(toasts).toEqual([]);
    });

    it('offers a reload when a save in flight does not land', async () => {
      const { host, page, script, bridge, toasts } = chatHost();
      script.isChatSaving = true;

      const refused = expect(bridge.reloadWorkshopChat!('character.png')).rejects.toMatchObject({ reason: 'host-operation-timeout' });
      for (let waited = 0; waited < 60_000; waited += 100) {
        await clock.armed(100);
        clock.advance(100);
      }
      await refused;
      expect(page.reloads).toEqual([]);
      expect(toasts).toHaveLength(1);

      // The manual refresh fails for its own reason and offers the notice again.
      script.isChatSaving = false;
      const reload = host.context.reloadCurrentChat as () => Promise<void>;
      const failure = new Error('reload failed');
      host.context.reloadCurrentChat = async () => { throw failure; };
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      toasts[0]!.options.onclick!();
      await vi.waitFor(() => expect(consoleError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('manual chat reload'), failure));
      expect(toasts).toHaveLength(2);

      host.context.reloadCurrentChat = reload;
      toasts[1]!.options.onclick!();
      await vi.waitFor(() => expect(page.reloads).toEqual(['chat-1']));
    });
  });

  it('exposes no raw host writers', () => {
    const bridge = ownerBridge(ownerHost());

    expect(bridge).not.toHaveProperty('eventOn');
    expect(bridge).not.toHaveProperty('setCurrentCharLorebooks');
    expect(bridge).not.toHaveProperty('saveSettings');
  });

  it('attributes a missing browser structuredClone instead of host data', () => {
    const host = ownerHost();
    host.context.extensionSettings = { regex: [{ id: 'global' }] };
    const bridge = ownerBridge(host);
    const originalStructuredClone = globalThis.structuredClone;
    try {
      Object.defineProperty(globalThis, 'structuredClone', {
        value: undefined,
        configurable: true,
      });
      expect(() => bridge.getWorkshopGlobalRegexes!())
        .toThrow(TypeError);
    } finally {
      Object.defineProperty(globalThis, 'structuredClone', {
        value: originalStructuredClone,
        configurable: true,
      });
    }
  });

  it('accepts the SillyTavern 1.17 host surface', () => {
    expect(() => ownerBridge(ownerHost())).not.toThrow();
  });

  it.each([
    'getOneCharacter', 'reloadCurrentChat', 'saveSettingsDebounced',
  ] as const)('identifies the missing SillyTavern context function %s', (capability) => {
    const host = ownerHost();
    delete host.context[capability];

    let failure: unknown;
    try {
      ownerBridge(host);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(WorkshopBootstrapError);
    expect(failure).toMatchObject({ reason: 'host-api-missing', capability });
  });

  it('confirms additional bindings in the distinct form SillyTavern reads', async () => {
    const host = bindingsHost();

    await expect(rebind(ownerBridge(host), {
      primary: 'Primary', additional: ['Existing', 'Managed', '', 'Managed'],
    })).resolves.toBeUndefined();
    expect(host.persistedAdditional()).toEqual(['Existing', 'Managed']);
  });

  it('reloads the host Worldbook list before binding a book it does not name yet', async () => {
    const host = bindingsHost();
    // The list this page loaded; the first reload predates the new book, as on TauriTavern.
    host.page.listedWorldbooks = ['Existing'];
    let staleListReloads = 1;
    host.hooks.reloadWorldbookList = async () => {
      if (staleListReloads > 0) { staleListReloads -= 1; return; }
      host.page.listedWorldbooks?.push('Managed');
    };

    await rebind(ownerBridge(host));
    expect(host.writesOf('setCurrentCharLorebooks')).toEqual([[{ additional: targetBindings.additional }]]);
    expect(host.persistedAdditional()).toEqual(targetBindings.additional);
  });

  // #1196: Helper refused these targets after the write was counted, so install and maintenance outcomes were unknown.
  it.each([
    { case: 'a link the card already had to a deleted book', listed: ['Managed'] },
    { case: 'a managed book deleted after the apply was prepared', listed: ['Existing'] },
  ])('refuses $case before submission and keeps every link', async ({ listed }) => {
    const host = bindingsHost();
    host.page.listedWorldbooks = listed;
    const writer = createApplyWriter(() => true, clock.port);
    const adapter = adapterOf(ownerBridge(host));

    const failure = await runPromise(writer.write('character-binding', (guard) => adapter.rebindCurrentCharacter(
      'character.png', currentBindings, targetBindings, guard,
    ))).catch((error: unknown) => error);

    expect(failure).toMatchObject({ submission: 'not-submitted', diagnostic: { reason: 'worldbook-missing' } });
    expect(writer.state).toMatchObject({ mutated: false });
    expect(host.writesOf('setCurrentCharLorebooks')).toEqual([]);
    expect(host.requestPaths()).not.toContain('/api/settings/save');
    expect(host.persistedAdditional()).toEqual(currentBindings.additional);
  });

  it('keeps the links of a card selected while the host Worldbook list reloads', async () => {
    const host = bindingsHost();
    host.page.listedWorldbooks = ['Existing'];
    let finishReload: (() => void) | undefined;
    host.hooks.reloadWorldbookList = () => new Promise<void>((resolve) => {
      finishReload = () => {
        host.page.listedWorldbooks?.push('Managed');
        resolve();
      };
    });
    const binding = rebind(writersOf(host, 'apply'));
    await vi.waitFor(() => expect(finishReload).toBeDefined());
    // SillyTavern selects the card before it announces the chat change.
    host.page.characterId = 'other.png';
    host.page.bindings = { primary: 'Other', additional: ['Other link'] };
    host.setPersistedAdditional(['Other link']);
    finishReload!();

    await expect(binding).rejects.toMatchObject(refusedBy('persisted-target-changed', 'binding-settings-read'));
    expect(host.writesOf('setCurrentCharLorebooks')).toEqual([]);
    expect(host.persistedAdditional()).toEqual(['Other link']);
  });

  it('submits the target bindings once through the debounced settings save', async () => {
    const host = bindingsHost();
    // The adapter observes additional books as SillyTavern reads them: distinct and non-empty.
    host.page.bindings = { primary: 'Primary', additional: ['Existing', '', 'Existing'] };
    host.setPersistedAdditional(['Existing', '', 'Existing']);

    await rebind(ownerBridge(host));
    expect(host.writes).toEqual([
      { operation: 'setCurrentCharLorebooks', args: [{ additional: targetBindings.additional }] },
      // Helper's immediate saveSettings would submit the same settings a second time.
      { operation: 'saveSettingsDebounced', args: [] },
    ]);
    expect(host.persistedAdditional()).toEqual(targetBindings.additional);
  });

  it.each([
    ['draft', refusedBy('new-character-editor', 'binding-native-setter')],
    ['unlisted', refusedBy('target-unlisted', 'binding-native-setter')],
    ['deleted', refusedBy('target-unlisted', 'binding-native-setter')],
    // SillyTavern selected another card after admission, while its saved links were read.
    ['reselected', refusedBy('character-changed', 'binding-pre-setter')],
  ])('refuses a %s binding target before the native setter can save it', async (state, refusal) => {
    const { host, set } = nativeBindingsHost();
    host.hooks.respond = () => {
      if (state === 'draft') host.context.menuType = 'create';
      if (state === 'unlisted') host.page.listedWorldbooks = ['Existing'];
      if (state === 'deleted') host.server.worldNames = ['Existing'];
      if (state === 'reselected') host.page.characterId = 'other.png';
      return undefined;
    };

    await expect(rebind(writersOf(host, 'apply'))).rejects.toMatchObject(refusal);
    expect(set).not.toHaveBeenCalled();
    expect(host.writes).toEqual([]);
  });

  it('preserves exact Worldbook names that the native setter would trim', async () => {
    const { host } = nativeBindingsHost();
    const additional = ['Existing', ' Managed '];
    host.page.listedWorldbooks = additional;
    host.server.worldNames = additional;
    await rebind(ownerBridge(host), { primary: 'Primary', additional });
    expect(host.persistedAdditional()).toEqual(additional);
  });

  it('does not submit through Helper after a native binding setter fails', async () => {
    const { host, set } = nativeBindingsHost();
    const failure = new Error('Native save failed');
    set.mockImplementation(() => { throw failure; });
    await expect(rebind(ownerBridge(host))).rejects.toBe(failure);
    expect(host.writes).toEqual([]);
  });

  it('confirms a binding save after Helper removes its runner listeners', async () => {
    const host = bindingsHost();
    host.context.eventSource = host.events;
    host.hooks.settingsSave = 'deferred';
    let removeRunnerListeners = () => {};
    host.globals.eventMakeFirst = (...args: Parameters<typeof host.events.makeFirst>) => {
      host.events.makeFirst(...args);
      removeRunnerListeners = () => host.events.removeListener(...args);
    };
    const confirmed = vi.fn();
    const saving = rebind(writersOf(host, 'apply')).then(confirmed);
    await vi.waitFor(() => expect(host.writesOf('saveSettingsDebounced')).toHaveLength(1));
    removeRunnerListeners();

    clock.advance(SETTINGS_SAVE_DELAY_MS);
    await saving;
    expect(confirmed).toHaveBeenCalledOnce();
    expect(host.persistedAdditional()).toEqual(targetBindings.additional);
  });

  it('reports an unsaved rebind at the read deadline as a readback mismatch', async () => {
    const host = bindingsHost();
    host.hooks.settingsSave = 'drop';

    const outcome = rebind(ownerBridge(host)).catch((error: unknown) => error);
    await vi.waitFor(() => expect(host.writesOf('saveSettingsDebounced')).toHaveLength(1));
    clock.advance(HOST_READ_TIMEOUT_MS);
    const unsaved = await outcome;
    // A decodable readback that lacks the target is not a settings structure error.
    expect(diagnoseTavernHostFailure(unsaved)).toEqual({ reason: 'readback-mismatch' });
    expect(unsaved).toMatchObject({ unconfirmed: 'save-not-announced' });
  });

  it.each([
    ['the target', [], undefined],
    ['the target beside a changed card', [{ name: 'other', extraBooks: ['Theirs'] }], { unconfirmed: 'other-bindings-changed' }],
  ])('trusts the last read over a missed save notification that stored %s', async (_stored, others, failure) => {
    const host = bindingsHost();
    host.hooks.settingsSave = 'drop';
    const outcome = rebind(ownerBridge(host)).then(() => undefined, (error: unknown) => error);
    await vi.waitFor(() => expect(host.writesOf('saveSettingsDebounced')).toHaveLength(1));
    host.server.charLore = [{ name: 'character', extraBooks: targetBindings.additional }, ...others];
    clock.advance(HOST_READ_TIMEOUT_MS);
    if (failure === undefined) expect(await outcome).toBeUndefined();
    else expect(await outcome).toMatchObject(failure);
  });

  it.each([
    ['without a world_info record', JSON.stringify({ world_info_settings: {} }), 'settings-response-invalid'],
    ['that is not JSON', '{', 'settings-json-invalid'],
    ['that is not one JSON object', '[]', 'settings-json-invalid'],
    ['with two records for the character', JSON.stringify({
      world_info_settings: {
        world_info: {
          charLore: [
            { name: 'character', extraBooks: targetBindings.additional },
            { name: 'character', extraBooks: targetBindings.additional },
          ],
        },
      },
    }), 'character-binding-record-duplicate'],
  ])('rejects persisted settings %s before submitting bindings', async (_label, settingsJson, reason) => {
    const host = bindingsHost();
    host.server.settingsJson = settingsJson;

    const failure = await rebind(ownerBridge(host)).catch((error: unknown) => error);
    expect(diagnoseTavernHostFailure(failure)).toEqual({ reason });
    expect(host.writes).toEqual([]);
  });

  it.each([
    ['saved bindings changed in another client', (host: OwnerHost) => {
      host.setPersistedAdditional(['Changed in another client']);
    }, refusedBy('persisted-target-changed', 'binding-settings-read')],
    ['locally changed bindings', (host: OwnerHost) => {
      host.page.bindings = { primary: 'Locally changed', additional: ['Existing'] };
    }, refusedBy('working-copy-diverged', 'binding-admission')],
    ['another current character', (host: OwnerHost) => {
      host.page.characterId = 'other.png';
    }, refusedBy('character-changed', 'binding-admission')],
  ])('rejects %s as a conflict without submitting', async (_label, change, refusal) => {
    const host = bindingsHost();
    change(host);

    await expect(rebind(ownerBridge(host))).rejects.toMatchObject(refusal);
    expect(host.writes).toEqual([]);
  });

  it.each(['legacy', 'apply'].flatMap(path => ['deferred', 'stale-save'].map(save => ({ path, save }))))(
    'confirms $path bindings after $save settings saves without releasing early', async ({ path, save }) => {
      const host = bindingsHost();
      // The debounced save runs later; so does native saveSettings while settings
      // load or a response-length override is active.
      host.hooks.settingsSave = save === 'stale-save' ? 'stale-then-deferred' : 'deferred';
      let settled = false;
      const outcome = rebind(writersOf(host, path)).finally(() => { settled = true; });
      await vi.waitFor(() => expect(host.writesOf('saveSettingsDebounced')).toHaveLength(1));

      clock.advance(SETTINGS_SAVE_DELAY_MS / 2);
      expect(settled).toBe(false);
      clock.advance(SETTINGS_SAVE_DELAY_MS / 2);
      await expect(outcome).resolves.toBeUndefined();
      // Both paths check the full settings snapshot before Helper can schedule its save.
      expect(host.requestPaths()).toEqual(Array.from(
        { length: save === 'stale-save' ? 3 : 2 },
        () => '/api/settings/get',
      ));
      expect(host.events.count('settings_updated')).toBe(0);
    },
  );

  it.each(['legacy', 'apply'])('stops confirming %s bindings at the deadline although saves keep arriving', async (path) => {
    // Saves keep landing without the bindings, as when another writer replaces
    // them: one with the Workshop's own save and one during every settings
    // read, which therefore outlasts the next save.
    const host = bindingsHost();
    host.hooks.settingsSave = 'drop';
    const landSave = () => { void host.events.emit('settings_updated'); };
    const scheduleSave = host.context.saveSettingsDebounced as () => void;
    host.context.saveSettingsDebounced = () => { scheduleSave(); landSave(); };
    const readMs = 2_000;
    host.hooks.respond = (request) => new Promise<HostResponse>((resolve) => {
      clock.port.setTimeout(() => {
        landSave();
        resolve(jsonResponse(host.persisted(request)));
      }, readMs);
    });
    const outcome = rebind(writersOf(host, path)).catch((error: unknown) => error);
    const settled = outcome.then(() => 'settled' as const);

    // Each settings read is answered after its time; the owner then reads again or gives up.
    let state: 'reading' | 'settled' = 'reading';
    for (let reads = 0; reads <= HOST_READ_TIMEOUT_MS / readMs + 3; reads += 1) {
      state = await Promise.race([clock.armed(readMs).then(() => 'reading' as const), settled]);
      if (state === 'settled') break;
      clock.advance(readMs);
    }
    expect(state).toBe('settled');
    // The first read precedes the write; the read that starts at the deadline is the last.
    expect(clock.port.now()).toBeLessThanOrEqual(readMs + HOST_READ_TIMEOUT_MS + readMs);
    const failure = await outcome;
    expect(diagnoseTavernHostFailure(failure)).toEqual({ reason: 'readback-mismatch' });
    expect(failure).toMatchObject({ unconfirmed: 'persisted-mismatch' });
    expect(host.events.count('settings_updated')).toBe(0);
  });

  it.each([
    ['current character', (host: OwnerHost) => { host.page.characterId = 'other.png'; }],
    ['current bindings', (host: OwnerHost) => {
      host.page.bindings = { primary: 'Primary', additional: ['Changed while reading settings'] };
    }],
  ])('rejects changed %s while reading persistent bindings', async (_label, change) => {
    const host = bindingsHost();
    let answerSettings!: () => void;
    host.hooks.respond = (request) => new Promise<HostResponse>((resolve) => {
      answerSettings = () => resolve(jsonResponse(host.persisted(request)));
    });
    const outcome = expect(rebind(ownerBridge(host))).rejects.toMatchObject(MUTATION_CONFLICT);
    await vi.waitFor(() => expect(host.requests).toHaveLength(1));

    change(host);
    answerSettings();

    await outcome;
    expect(host.writes).toEqual([]);
  });

  it('captures native Regex execution gates and the active preset source', () => {
    const globalRegexes = [{ id: 'global', scriptName: 'Global', substituteRegex: 2 }];
    const presetRegexes = [{ id: 'preset', scriptName: 'Active preset', substituteRegex: 1 }];
    const host = ownerHost();
    const legacyReads: string[] = [];
    // The legacy JSR projection and extension status must not be used; the latter reaches the network.
    host.globals.getTavernRegexes = () => { legacyReads.push('getTavernRegexes'); };
    host.globals.getExtensionStatus = () => { legacyReads.push('getExtensionStatus'); };
    Object.assign(host.context, {
      characterId: 3,
      characters: {
        3: { avatar: 'current.png', data: { extensions: { regex_scripts: [] } } },
      },
      extensionSettings: {
        disabledExtensions: ['regex'],
        character_allowed_regex: ['current.png'],
        preset_allowed_regex: { textgenerationwebui: ['Another preset'] },
        regex: globalRegexes,
      },
      getPresetManager: () => ({
        apiId: 'textgenerationwebui',
        getSelectedPresetName: () => 'Actually active',
        // SillyTavern keeps the preset's Regex scripts in this extension field.
        readPresetExtensionField: ({ path }: { path: string }) => (path === 'regex_scripts' ? presetRegexes : undefined),
      }),
    });
    const bridge = ownerBridge(host);

    expect(bridge.captureWorkshopRegexExecution!()).toEqual({
      extensionEnabled: false,
      characterAllowed: true,
      activePreset: { apiId: 'textgenerationwebui', name: 'Actually active', allowed: false },
    });
    const capturedGlobal = bridge.getWorkshopGlobalRegexes!();
    const capturedPreset = bridge.getWorkshopPresetRegexes!();
    expect(capturedGlobal).toEqual(globalRegexes);
    expect(capturedGlobal).not.toBe(globalRegexes);
    expect(capturedPreset).toEqual(presetRegexes);
    expect(capturedPreset).not.toBe(presetRegexes);
    expect(legacyReads).toEqual([]);
    expect(bridge).not.toHaveProperty('getTavernRegexes');
    expect(bridge).not.toHaveProperty('getExtensionStatus');
  });

  it.each([
    { refreshSource: 'context', shallow: false },
    // A lazily loaded card has no json_data until SillyTavern reloads it.
    { refreshSource: 'native-module', shallow: true },
  ])(
    'writes partial managed Regex updates using $refreshSource refresh with same-name IDs, shallow=$shallow', async ({ refreshSource, shallow }) => {
    // Items a write cannot address stay in place, exactly as stored.
    const unrelated = [...rulesWithoutIds, 'not a Regex'];
    const originalRegexes: unknown[] = [{
      id: 'existing',
      scriptName: 'Managed',
      hostOnly: { preserve: true },
    }, ...unrelated];
    let persistedRegexes: unknown[] = structuredClone(originalRegexes);
    const persistenceEvents: string[] = [];
    let persistencePending = false;
    const writeExtensionField = () => {
      persistenceEvents.push('legacy write');
      throw new TypeError('legacy writer must not be called');
    };
    const context: Record<string, unknown> = {
      characterId: 2,
      characters: {
        2: {
          name: '《道渊》v5.3',
          avatar: '《道渊》v5.31.png',
          chat: 'current-chat',
          data: { extensions: { regex_scripts: renderRegexPanel(originalRegexes) } },
          ...(!shallow && { json_data: JSON.stringify({
            chat: 'current-chat',
            data: { extensions: { regex_scripts: originalRegexes } },
          }) }),
        },
      },
      extensionSettings: {
        disabledExtensions: [],
        character_allowed_regex: ['《道渊》v5.31.png'],
      },
      getRequestHeaders: () => ({ 'X-CSRF-Token': 'test' }),
      writeExtensionField,
    };
    const getOneCharacter = async (avatar: string) => {
      expect(persistenceEvents).toEqual(['merge', 'readback']);
      expect(avatar).toBe('《道渊》v5.31.png');
      persistenceEvents.push('refresh');
      persistencePending = false;
      const data = {
        extensions: { regex_scripts: structuredClone(persistedRegexes) },
      };
      (context.characters as Record<number, unknown>)[2] = {
        name: '《道渊》v5.3',
        avatar: '《道渊》v5.31.png',
        chat: 'current-chat',
        data,
        json_data: JSON.stringify({ chat: 'current-chat', data }),
      };
    };
    // The writer neither reselects the character nor reloads the chat.
    const selectCharacterById = async () => { persistenceEvents.push('select'); };
    const reloadCurrentChat = async () => { persistenceEvents.push('reload'); };
    const fetch = async (pathname: string, init: RequestInit) => {
      if (pathname === '/api/characters/get') {
        expect(JSON.parse(String(init.body))).toEqual({
          avatar_url: '《道渊》v5.31.png',
        });
        if (persistencePending) persistenceEvents.push('readback');
        return {
          ok: true,
          json: async () => ({
            data: { extensions: { regex_scripts: persistedRegexes } },
          }),
        };
      }
      if (pathname === '/api/characters/merge-attributes') {
        expect(init).toEqual(expect.objectContaining({ method: 'POST' }));
        persistenceEvents.push('merge');
        persistencePending = true;
        const body = JSON.parse(String(init.body)) as Readonly<{
          avatar: string;
          data: { extensions: { regex_scripts: unknown[] } };
        }>;
        expect(body.avatar).toBe('《道渊》v5.31.png');
        persistedRegexes = structuredClone(
          body.data.extensions.regex_scripts,
        );
        return { ok: true };
      }
      throw new TypeError(`Unexpected test request: ${pathname}`);
    };
    Object.assign(context, {
      getOneCharacter: refreshSource === 'context' ? getOneCharacter : undefined,
      selectCharacterById,
      reloadCurrentChat,
    });
    const editor = setCharacterEditorJsonData(JSON.stringify({
      chat: 'previous-chat',
      data: { extensions: { regex_scripts: originalRegexes } },
    }), '《道渊》v5.31.png');
    const source = ownerSource({
      document: document.implementation.createHTMLDocument(),
      parent: { document } as unknown as Window,
      fetch,
      SillyTavern: { getContext: () => context },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
      refreshSource === 'native-module' ? getOneCharacter : undefined,
    );
    const capture = await (
      bridge.captureWorkshopCharacterRegexes as () => Promise<{
        target: { sessionIndex: number; avatar: string };
        rawRegexes: unknown[];
      }>
    )();

    expect(capture).toEqual({
      target: { sessionIndex: 2, avatar: '《道渊》v5.31.png' },
      rawRegexes: originalRegexes,
    });
    expect(capture.rawRegexes).not.toBe(originalRegexes);
    await (
      bridge.mutateWorkshopCharacterRegexes as (
        input: unknown,
      ) => Promise<void>
    )({
      target: capture.target,
      expectedRawRegexes: capture.rawRegexes,
      removals: [],
      updates: [{
        id: 'new-managed',
        scriptName: 'Managed',
        expectedScriptName: null,
        expected: null,
        mode: 'replace',
        fields: { disabled: false },
      }],
      managedOrderIds: ['existing', 'new-managed'],
    });

    // One merge submission, confirmed, then one refresh; never the legacy writer.
    expect(persistenceEvents).toEqual(['merge', 'readback', 'refresh']);
    // The form takes the confirmed card; the visible draft stays.
    expect(JSON.parse(editor.value)).toEqual({
      chat: 'current-chat',
      data: { extensions: { regex_scripts: [...originalRegexes, { id: 'new-managed', scriptName: 'Managed', disabled: false }] } },
    });
    expect(editor.form!.querySelector('textarea')!.value).toBe('Unsaved draft');
    const afterAddition = await (
      bridge.captureWorkshopCharacterRegexes as () => Promise<{
        target: { sessionIndex: number; avatar: string };
        rawRegexes: unknown[];
      }>
    )();
    expect(afterAddition.rawRegexes).toStrictEqual([
      ...originalRegexes,
      { id: 'new-managed', scriptName: 'Managed', disabled: false },
    ]);
    persistenceEvents.length = 0;

    await (
      bridge.mutateWorkshopCharacterRegexes as (
        input: unknown,
      ) => Promise<void>
    )({
      target: afterAddition.target,
      expectedRawRegexes: afterAddition.rawRegexes,
      removals: [],
      updates: [],
      managedOrderIds: ['new-managed', 'existing'],
    });
    expect(persistedRegexes).toStrictEqual([
      { id: 'new-managed', scriptName: 'Managed', disabled: false },
      ...unrelated,
      originalRegexes[0],
    ]);
    expect(persistenceEvents).toEqual(['merge', 'readback', 'refresh']);
    expect(JSON.parse(editor.value)).toEqual({ chat: 'current-chat', data: { extensions: { regex_scripts: persistedRegexes } } });
  });

  it('captures final character Regex and bindings from persistent authority', async () => {
    const memoryRegexes = [{ id: 'memory', scriptName: 'Memory' }];
    let persistedRegexes = structuredClone(memoryRegexes);
    let persistedPrimary = 'Memory primary';
    let persistedAdditional = ['Memory additional'];
    const editorJsonData = JSON.stringify({
      data: {
        extensions: {
          regex_scripts: memoryRegexes,
          world: 'Memory primary',
        },
      },
    });
    const context: Record<string, unknown> = {
      characterId: 1,
      characters: {
        1: {
          avatar: 'character.png',
          data: {
            extensions: {
              regex_scripts: memoryRegexes,
              world: 'Memory primary',
            },
          },
          json_data: editorJsonData,
        },
      },
    };
    setCharacterEditorJsonData(editorJsonData);
    const fetch = async (pathname: string) => ({
      ok: true,
      json: async () => pathname === '/api/characters/get'
        ? {
            data: {
              extensions: {
                regex_scripts: persistedRegexes,
                world: persistedPrimary,
              },
            },
          }
        : {
            settings: JSON.stringify({
              world_info_settings: {
                world_info: {
                  charLore: [{
                    name: 'character',
                    extraBooks: persistedAdditional,
                  }],
                },
              },
            }),
            world_names: [],
          },
    });
    const source = ownerSource({
      fetch,
      getCharWorldbookNames: () => ({
        primary: 'Memory primary',
        additional: ['Memory additional'],
      }),
      SillyTavern: { getContext: () => context },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );

    await expect((
      bridge.captureWorkshopCharacterRegexes as () => Promise<{
        rawRegexes: readonly unknown[];
      }>
    )()).resolves.toMatchObject({ rawRegexes: persistedRegexes });
    await expect((
      bridge.getCharWorldbookNames as (target: string) => Promise<unknown>
    )('current')).resolves.toEqual({
      primary: persistedPrimary,
      additional: persistedAdditional,
    });

    persistedRegexes = [{ id: 'other-client', scriptName: 'Other client' }];
    persistedPrimary = 'Other primary';
    persistedAdditional = ['Other additional'];
    await expect((
      bridge.captureWorkshopCharacterRegexes as () => Promise<{
        rawRegexes: readonly unknown[];
      }>
    )()).rejects.toMatchObject({ reason: 'character-regexes-unsynchronized' });
    await expect((
      bridge.getCharWorldbookNames as (target: string) => Promise<unknown>
    )('current')).rejects.toMatchObject({ reason: 'character-bindings-unsynchronized' });
  });

  it.each([
    ['session index', (context: Record<string, unknown>) => {
      context.characterId = 2;
    }],
    ['avatar', (context: Record<string, unknown>) => {
      const characters = context.characters as Record<number, Record<string, unknown>>;
      characters[1]!.avatar = 'replacement.png';
    }],
    ['raw Regex state', (_context: Record<string, unknown>, regexes: Record<string, unknown>[]) => {
      regexes.push({
        id: 'local-change',
        scriptName: 'Local change',
      });
    }],
    ['unrelated Regex ID', (_context: Record<string, unknown>, regexes: Record<string, unknown>[]) => {
      regexes[1]!.id = 'user-entered-id';
    }],
    ['unrelated Regex replacement', (_context: Record<string, unknown>, regexes: Record<string, unknown>[]) => {
      Object.assign(regexes[1]!, { id: crypto.randomUUID(), replaceString: 'edited in Tavern' });
    }],
  ] as const)(
    'rejects changed captured character %s before persistence',
    async (_caseName, change) => {
      const originalRegexes: Record<string, unknown>[] = [
        { id: 'managed', scriptName: 'Managed' },
        { id: null, scriptName: 'Unrelated', replaceString: 'stored' },
      ];
      const context: Record<string, unknown> = {
        characterId: 1,
        characters: {
          1: {
            avatar: 'target.png',
            data: { extensions: { regex_scripts: originalRegexes } },
          },
          2: {
            avatar: 'other.png',
            data: { extensions: { regex_scripts: [] } },
          },
        },
        getRequestHeaders: () => ({}),
      };
      const requests: unknown[] = [];
      const fetch = (...request: unknown[]) => { requests.push(request); };
      const source = ownerSource({
        fetch,
        SillyTavern: { getContext: () => context },
      });
      const bridge = createWorkshopTavernOwnerBridge(
        withRequiredOwnerCapabilities(source),
      );
      const capture = {
        target: { sessionIndex: 1, avatar: 'target.png' },
        rawRegexes: structuredClone(originalRegexes),
      };
      change(context, originalRegexes);

      await expect((bridge.mutateWorkshopCharacterRegexes as (
        input: unknown,
      ) => Promise<void>)({
        target: capture.target,
        expectedRawRegexes: capture.rawRegexes,
        removals: [],
        updates: [{
          id: 'managed',
          scriptName: 'Managed',
          expectedScriptName: 'Managed',
          expected: originalRegexes[0],
          mode: 'merge',
          fields: { disabled: true },
        }],
        managedOrderIds: ['managed'],
      })).rejects.toMatchObject({
        code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
      });
      expect(requests).toEqual([]);
    },
  );

  it.each([
    // The host steps run before the failure stops the write: the merge
    // submission, then the character refresh. Neither reselects nor reloads.
    ['request headers rejection', 'headers', { code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED' }, []],
    ['pre-write read rejection', 'before-write', { code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED' }, []],
    // A native form save sends the form as the card's base, so without a
    // form to reconcile nothing is written.
    ['missing editor form', 'missing-editor', { code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED' }, []],
    ['merge rejection', 'merge', { reason: 'host-response-invalid' }, ['merge']],
    ['readback rejection', 'readback', { reason: 'host-response-invalid' }, ['merge']],
    ['readback mismatch', 'readback-mismatch', { reason: 'character-response-invalid' }, ['merge']],
    ['invalid readback response', 'invalid-readback', { reason: 'host-response-invalid' }, ['merge']],
    ['malformed readback JSON', 'malformed-readback', { reason: 'host-json-invalid' }, ['merge']],
    ['character refresh rejection', 'refresh', null, ['merge', 'refresh']],
    ['current character changed during refresh', 'identity', { reason: 'character-response-invalid' }, ['merge', 'refresh']],
    ['current memory desynchronization', 'memory', { reason: 'character-response-invalid' }, ['merge', 'refresh']],
    ['reloaded card without its JSON', 'card-json', {
      reason: 'character-response-invalid', hostOperation: 'refreshCharacterEditor', hostPhase: 'card-json',
    }, ['merge', 'refresh']],
  ] as const)('fails closed for character persistence %s', async (
    _caseName,
    failure,
    expectedError,
    expectedSteps,
  ) => {
    const hostFailure = new Error('host command failed');
    const hostSteps: string[] = [];
    const rawRegexes = [{ id: 'managed', scriptName: 'Managed' }, { id: null, scriptName: 'Third-party' }];
    let persistedRegexes = JSON.parse(JSON.stringify(rawRegexes)) as unknown[];
    let readCount = 0;
    const fetch = async (pathname: string, init: RequestInit) => {
      if (pathname === '/api/characters/merge-attributes') {
        hostSteps.push('merge');
        if (failure === 'merge') return { ok: false };
        const body = JSON.parse(String(init.body)) as Readonly<{
          avatar: string;
          data: { extensions: { regex_scripts: unknown[] } };
        }>;
        expect(body.avatar).toBe('target.png');
        persistedRegexes = structuredClone(
          body.data.extensions.regex_scripts,
        );
        return { ok: true };
      }
      expect(pathname).toBe('/api/characters/get');
      readCount += 1;
      if (failure === 'before-write' && readCount === 2) return { ok: false };
      if (readCount <= 2) {
        return {
          ok: true,
          json: async () => ({
            data: { extensions: { regex_scripts: rawRegexes } },
          }),
        };
      }
      if (failure === 'readback') return { ok: false };
      if (failure === 'invalid-readback') return { ok: true };
      return {
        ok: true,
        json: async () => {
          if (failure === 'malformed-readback') {
            throw new SyntaxError('Malformed character JSON');
          }
          return {
            data: {
              extensions: {
                regex_scripts: failure === 'readback-mismatch'
                  ? rawRegexes
                  : persistedRegexes,
              },
            },
          };
        },
      };
    };
    const data = { extensions: { regex_scripts: rawRegexes } };
    const otherData = { extensions: { regex_scripts: [] } };
    const formBefore = JSON.stringify({ data });
    const editor = setCharacterEditorJsonData(formBefore, 'target.png');
    if (failure === 'missing-editor') document.body.replaceChildren();
    const context: Record<string, unknown> = {
      characterId: 1,
      characters: {
        1: {
          avatar: 'target.png',
          data,
          json_data: JSON.stringify({ data }),
        },
        2: {
          avatar: 'other.png',
          data: otherData,
          json_data: JSON.stringify({ data: otherData }),
        },
      },
      extensionSettings: {
        disabledExtensions: [],
        character_allowed_regex: ['target.png'],
      },
      getRequestHeaders: () => {
        if (failure === 'headers' && readCount === 2) throw new Error('headers failed');
        return {};
      },
    };
    context.getOneCharacter = async (avatar: string) => {
      hostSteps.push('refresh');
      expect(avatar).toBe('target.png');
      if (failure === 'refresh') throw hostFailure;
      if (failure !== 'memory') {
        const nextData = {
          extensions: { regex_scripts: structuredClone(persistedRegexes) },
        };
        (context.characters as Record<number, unknown>)[1] = {
          avatar: 'target.png',
          data: nextData,
          ...(failure !== 'card-json' && { json_data: JSON.stringify({ data: nextData }) }),
        };
      }
      if (failure === 'identity') context.characterId = 2;
    };
    context.selectCharacterById = async () => { hostSteps.push('select'); };
    context.reloadCurrentChat = async () => { hostSteps.push('reload'); };
    const source = ownerSource({
      fetch,
      SillyTavern: {
        getContext: () => context,
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );
    const capture = await (
      bridge.captureWorkshopCharacterRegexes as () => Promise<{
        target: { sessionIndex: number; avatar: string };
        rawRegexes: unknown[];
      }>
    )();

    const mutationResult = (bridge.mutateWorkshopCharacterRegexes as (
      input: unknown,
    ) => Promise<void>)({
      target: capture.target,
      expectedRawRegexes: capture.rawRegexes,
      removals: [],
      updates: [{
        id: 'managed',
        scriptName: 'Managed',
        expectedScriptName: 'Managed',
        expected: rawRegexes[0],
        mode: 'merge',
        fields: { disabled: true },
      }],
      managedOrderIds: ['managed'],
    });
    if (expectedError) await expect(mutationResult).rejects.toMatchObject(expectedError);
    else await expect(mutationResult).rejects.toBe(hostFailure);
    if (failure === 'malformed-readback') {
      // The parser's message can quote the saved card, so it is not kept as the cause.
      const error: unknown = await mutationResult.catch((cause: unknown) => cause);
      expect((error as Error).cause).toBeUndefined();
    }
    if (expectedSteps.length === 0) {
      await expect(mutationResult).rejects.toMatchObject({
        code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED',
        owner: 'daoyuan-workshop-tavern-owner',
      });
    } else {
      await expect(mutationResult).rejects.not.toMatchObject({
        code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED',
      });
    }
    if (failure === 'missing-editor') {
      await expect(mutationResult).rejects.toMatchObject({
        cause: { reason: 'character-response-invalid', hostOperation: 'refreshCharacterEditor', hostPhase: 'editor-unavailable' },
      });
    }
    expect(hostSteps).toEqual(expectedSteps);
    // Only a confirmed and loaded collection reaches the form.
    expect(editor.value).toBe(formBefore);
  });

  it.each([
    ['as SillyTavern saved it', null],
    // SillyTavern's Regex editor keeps an empty depth field as parseInt(''), NaN, and saves it as null.
    ['while the Regex editor holds an empty depth as NaN', Number.NaN],
  ])('reads and mutates the current raw character Regex collection without losing host data, %s', async (
    _label,
    emptyDepth,
  ) => {
    const rawRegexes = [
      {
        id: 'local-regex',
        scriptName: 'Local Regex',
        substituteRegex: 2,
        minDepth: emptyDepth,
        maxDepth: emptyDepth,
        unknown: { nested: ['preserve-me'] },
      },
      {
        id: 'built-in',
        scriptName: 'Reviewed built-in',
        disabled: true,
        substituteRegex: 1,
        hostOnly: 'survives-merge',
      },
      { id: 'obsolete', scriptName: 'Obsolete', hostOnly: true },
      { id: 'managed', scriptName: 'Old managed name', legacy: true },
    ];
    // The host steps this write takes: never a legacy writer, one refresh after the merge.
    const hostSteps: string[] = [];
    const writeExtensionField = async () => { hostSteps.push('legacy write'); };
    const replaceTavernRegexes = () => { hostSteps.push('legacy replace'); };
    let persistedRegexes = JSON.parse(JSON.stringify(rawRegexes)) as unknown[];
    const fetch = async (pathname: string, init: RequestInit) => {
      if (pathname === '/api/characters/merge-attributes') {
        const body = JSON.parse(String(init.body)) as Readonly<{
          avatar: string;
          data: { extensions: { regex_scripts: unknown[] } };
        }>;
        expect(body.avatar).toBe('character.png');
        persistedRegexes = structuredClone(
          body.data.extensions.regex_scripts,
        );
        return { ok: true };
      }
      expect(pathname).toBe('/api/characters/get');
      expect(JSON.parse(String(init.body))).toEqual({
        avatar_url: 'character.png',
      });
      return {
        ok: true,
        json: async () => ({
          data: { extensions: { regex_scripts: persistedRegexes } },
        }),
      };
    };
    const context: Record<string, unknown> = {
      characterId: 2,
      characters: {
        2: {
          avatar: 'character.png',
          data: { extensions: { regex_scripts: rawRegexes } },
          json_data: JSON.stringify({
            data: { extensions: { regex_scripts: rawRegexes } },
          }),
        },
      },
      extensionSettings: {
        disabledExtensions: [],
        character_allowed_regex: ['character.png'],
      },
      getRequestHeaders: () => ({}),
      writeExtensionField,
    };
    const editor = setCharacterEditorJsonData(JSON.stringify({
      data: { extensions: { regex_scripts: rawRegexes } },
    }));
    const getOneCharacter = async (avatar: string) => {
      hostSteps.push('refresh');
      expect(avatar).toBe('character.png');
      const characters = context.characters as Record<number, unknown>;
      const data = { extensions: { regex_scripts: structuredClone(persistedRegexes) } };
      characters[2] = {
        avatar: 'character.png',
        data,
        json_data: JSON.stringify({ data }),
      };
    };
    const selectCharacterById = async (
      characterId: number,
      options: Readonly<{ switchMenu: boolean }>,
    ) => {
      hostSteps.push('select');
      expect(characterId).toBe(2);
      expect(options).toEqual({ switchMenu: false });
      const selected = (context.characters as Record<number, {
        json_data: string;
      }>)[characterId]!;
      setCharacterEditorJsonData(selected.json_data);
    };
    const reloadCurrentChat = async () => { hostSteps.push('reload'); };
    context.getOneCharacter = getOneCharacter;
    context.selectCharacterById = selectCharacterById;
    context.reloadCurrentChat = reloadCurrentChat;
    const source = ownerSource({
      fetch,
      replaceTavernRegexes,
      SillyTavern: {
        getContext: () => context,
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );

    const capture = await (
      bridge.captureWorkshopCharacterRegexes as () => Promise<{
        target: { sessionIndex: number; avatar: string };
        rawRegexes: typeof rawRegexes;
      }>
    )();
    const observed = capture.rawRegexes;
    const savedRegexes = JSON.parse(JSON.stringify(rawRegexes)) as typeof rawRegexes;
    expect(observed).toEqual(savedRegexes);
    expect(observed).not.toBe(rawRegexes);
    expect(observed[0]?.unknown).not.toBe(rawRegexes[0]?.unknown);

    await (
      bridge.mutateWorkshopCharacterRegexes as (
        input: unknown,
      ) => Promise<void>
    )({
      target: capture.target,
      expectedRawRegexes: capture.rawRegexes,
      removals: [{
        id: 'obsolete',
        scriptName: 'Obsolete',
        expected: rawRegexes[2],
      }],
      updates: [
        {
          id: 'built-in',
          scriptName: 'Reviewed built-in',
          expectedScriptName: 'Reviewed built-in',
          expected: rawRegexes[1],
          mode: 'merge',
          fields: { disabled: false, replaceString: 'reviewed' },
        },
        {
          id: 'managed',
          scriptName: 'Managed replacement',
          expectedScriptName: 'Old managed name',
          expected: rawRegexes[3],
          mode: 'replace',
          fields: { substituteRegex: 0, managedOnly: true },
        },
        {
          id: 'new-managed',
          scriptName: 'New managed Regex',
          expectedScriptName: null,
          expected: null,
          mode: 'replace',
          fields: { substituteRegex: 1, newOnly: true },
        },
      ],
      managedOrderIds: ['new-managed', 'managed'],
    });

    expect(persistedRegexes).toEqual([
      savedRegexes[0],
      {
        ...rawRegexes[1],
        disabled: false,
        replaceString: 'reviewed',
      },
      {
        substituteRegex: 1,
        newOnly: true,
        id: 'new-managed',
        scriptName: 'New managed Regex',
      },
      {
        substituteRegex: 0,
        managedOnly: true,
        id: 'managed',
        scriptName: 'Managed replacement',
      },
    ]);
    expect(rawRegexes[1]).toMatchObject({ disabled: true });
    expect(hostSteps).toEqual(['refresh']);
    expect(JSON.parse(editor.value)).toEqual({ data: { extensions: { regex_scripts: persistedRegexes } } });
    expect(bridge).not.toHaveProperty('replaceTavernRegexes');
  });

  it('projects Worldbook entries from persisted settings when the list route is absent', async () => {
    const host = ownerHost();
    host.server.worldbooks.set('Managed', {
      entries: {
        later: persistedWorldbookEntry({ uid: 2, displayIndex: 20, comment: 'Later' }),
        earlier: persistedWorldbookEntry({
          uid: 1,
          displayIndex: 10,
          comment: 'Earlier',
          substituteRegex: 2,
          extra: { daoyuanWorkshopComponentSelection: { schemaVersion: 1 } },
        }),
      },
    });
    host.page.listedWorldbooks = [];
    let cachedReads = 0;
    // The cached JSR projection must not be used.
    host.globals.getWorldbook = () => { cachedReads += 1; };
    const bridge = ownerBridge(host);

    await expect(bridge.getWorldbookNames!()).resolves.toEqual(['Managed']);
    await expect(bridge.getWorldbook!('Managed')).resolves.toMatchObject([
      {
        uid: 1,
        name: 'Earlier',
        enabled: true,
        strategy: {
          type: 'selective',
          keys: ['/persisted/gu'],
          keys_secondary: { logic: 'and_any', keys: [] },
          scan_depth: 'same_as_global',
        },
        extra: { daoyuanWorkshopComponentSelection: { schemaVersion: 1 } },
      },
      { uid: 2, name: 'Later' },
    ]);
    expect(cachedReads).toBe(0);
  });

  it.each([
    ['missing names', { settings: persistedTavernSettings([]).settings }],
    ['non-string names', { ...persistedTavernSettings([]), world_names: [123] }],
    ['too many names', persistedTavernSettings(
      Array.from({ length: 16_385 }, (_, index) => `Worldbook ${index}`),
    )],
  ] as const)('rejects persisted settings with %s', async (_, responseData) => {
    const host = ownerHost();
    host.hooks.respond = () => jsonResponse(responseData);

    const failure = await Promise.resolve(ownerBridge(host).getWorldbookNames!()).catch((error: unknown) => error);
    expect(diagnoseTavernHostFailure(failure)).toEqual({ reason: 'settings-response-invalid' });
  });

  it('reads raw managed Worldbooks and rejects owner-boundary target races', async () => {
    const original = {
      entries: { 1: persistedWorldbookEntry({ content: 'captured' }) },
      hostOnly: { preserve: true },
    };
    const host = worldbookHost('Managed', original);
    const bridge = ownerBridge(host);

    const captured = await bridge.readWorkshopWorldbookSnapshot!('Managed') as { raw: unknown; entries: unknown };
    expect(captured.raw).toEqual(original);
    expect(captured.raw).not.toBe(original);
    expect(captured.entries).toMatchObject([{ content: 'captured' }]);

    host.server.worldbooks.set('Managed', {
      entries: { 1: persistedWorldbookEntry({ content: 'locally changed' }) },
      hostOnly: { preserve: true },
    });
    await expect(bridge.createOrReplaceWorldbook!('Managed', [{ uid: 1 }], { render: 'debounced' }, captured.raw))
      .rejects.toMatchObject(MUTATION_CONFLICT);

    host.server.worldNames = [];
    await expect(bridge.readWorkshopWorldbookSnapshot!('Managed')).resolves.toEqual({ status: 'absent' });
    host.server.worldNames = ['Managed', 'Managed'];
    await expect(bridge.readWorkshopWorldbookSnapshot!('Managed')).rejects.toThrow(TypeError);
    host.server.worldNames = ['Managed'];
    await expect(bridge.createOrReplaceWorldbook!('Managed', [{ uid: 1 }], { render: 'debounced' }, null))
      .rejects.toMatchObject(MUTATION_CONFLICT);
    expect(host.writes).toEqual([]);
    expect(host.events.subscribed()).toEqual([]);
  });

  it.each([
    { scenario: 'replacement', exists: true, race: null, written: true, foreign: false, reads: { settings: 1, worldbook: 2 } },
    { scenario: 'replacement of a book parsed in another realm', exists: true, race: null, written: true, foreign: true, reads: { settings: 1, worldbook: 2 } },
    { scenario: 'creation', exists: false, race: null, written: true, foreign: false, reads: { settings: 1, worldbook: 1 } },
    { scenario: 'replacement whose content changes after preflight', exists: true, race: 'content', written: false, foreign: false, reads: { settings: 1, worldbook: 1 } },
    { scenario: 'replacement whose unmodelled field changes after preflight', exists: true, race: 'unknown-field', written: false, foreign: false, reads: { settings: 1, worldbook: 1 } },
    { scenario: 'replacement whose name becomes ambiguous after preflight', exists: true, race: 'duplicate', written: false, foreign: false, reads: { settings: 1, worldbook: 0 } },
    { scenario: 'replacement whose book disappears after preflight', exists: true, race: 'absent', written: false, foreign: false, reads: { settings: 1, worldbook: 0 } },
  ] as const)('reads a managed Worldbook once before writing it: $scenario', async ({
    exists, race, written, foreign, reads,
  }) => {
    const before = { entries: { 1: persistedWorldbookEntry({ content: 'before' }) }, hostOnly: { keep: true } };
    const target = { entries: { 1: persistedWorldbookEntry({ content: 'target' }) } };
    const host = ownerHost();
    host.server.worldbooks.set('Managed', target);
    if (foreign) host.hooks.respond = (request) => jsonResponse(runInNewContext(`(${JSON.stringify(host.persisted(request))})`));
    const adapter = legacyOwnerAdapter(ownerBridge(host));
    const { entries } = await runPromise(adapter.readWorldbook('Managed'));
    host.server.worldbooks.set('Managed', before);
    const expected = exists ? await runPromise(adapter.readWorldbook('Managed')) : null;
    if (!exists) host.server.worldNames = [];
    // A change after preflight must still be seen by the owner's one read.
    if (race === 'content') host.server.worldbooks.set('Managed', { ...before, entries: { 1: persistedWorldbookEntry({ content: 'changed' }) } });
    if (race === 'unknown-field') host.server.worldbooks.set('Managed', { ...before, hostOnly: { keep: false } });
    if (race === 'duplicate') host.server.worldNames = ['Managed', 'Managed'];
    if (race === 'absent') host.server.worldNames = [];
    host.requests.length = 0;

    const outcome = runPromise(adapter.replaceWorldbook('Managed', expected, entries));
    if (written) await expect(outcome).resolves.toBeUndefined();
    else if (race === 'duplicate') await expect(outcome).rejects.toMatchObject({ submission: 'not-submitted' });
    else await expect(outcome).rejects.toThrow(WorkshopTavernMutationConflictError);
    expect(host.requestPaths().filter((path) => path === '/api/worldinfo/edit')).toHaveLength(written ? 1 : 0);
    // Index and content are each read once before the write; durable
    // confirmation then rereads only the saved content.
    const paths = host.requestPaths();
    expect(paths.filter((pathname) => pathname === '/api/settings/get')).toHaveLength(reads.settings);
    expect(paths.filter((pathname) => pathname === '/api/worldinfo/get')).toHaveLength(reads.worldbook);
    if (written) expect(paths.at(-1)).toBe('/api/worldinfo/get');
  });

  it('reports an expired replacement precheck as not submitted and ignores the late book index', async () => {
    const host = worldbookHost('Managed', { entries: { 1: persistedWorldbookEntry() } });
    const adapter = legacyOwnerAdapter(ownerBridge(host));
    const expected = await runPromise(adapter.readWorldbook('Managed'));
    host.requests.length = 0;
    let answerSettings!: () => void;
    const readIndex = vi.fn();
    // This host still delivers its index after cancellation. Only a live
    // replacement precheck may use that index to start reading the body.
    host.hooks.respond = (request) => request.pathname === '/api/settings/get'
      ? new Promise<HostResponse>((resolve) => {
        answerSettings = () => resolve({ ok: true, json: async () => { readIndex(); return host.persisted(request); } });
      })
      : undefined;
    const outcome = runPromise(adapter.replaceWorldbook('Managed', expected, [])).catch((error: unknown) => error);
    await vi.waitFor(() => expect(host.requests).toHaveLength(1));
    clock.advance(HOST_READ_TIMEOUT_MS);

    expect(await outcome).toMatchObject({
      submission: 'not-submitted',
      diagnostic: { stage: 'apply-write', field: 'worldbook-entry', reason: 'host-operation-timeout' },
      cause: { cause: {
        hostOperation: 'readWorkshopWorldbookSnapshot', worldbookName: 'Managed', timeoutMs: HOST_READ_TIMEOUT_MS,
        reads: { requests: [{ endpoint: 'settings', phase: 'awaiting-response', elapsedMs: HOST_READ_TIMEOUT_MS }], omittedCount: 0 },
      } },
    });
    expect(host.requests[0]?.signal?.aborted).toBe(true);
    answerSettings();
    await vi.waitFor(() => expect(readIndex).toHaveBeenCalledOnce());
    expect(host.requestPaths()).toEqual(['/api/settings/get']);
  });

  it.each(['replace', 'enabled'].flatMap(mutation => ['http', 'network', 'json'].map(failure => ({ mutation, failure }))))(
    'preserves $failure failures before the owner submits a Worldbook $mutation', async ({ mutation, failure }) => {
      const original = new Error(`Original ${failure} failure`);
      const host = ownerHost({ nativeWorldbooks: true });
      // The owner's single pre-write read fails, before its actual write starts.
      host.hooks.respond = () => {
        if (failure === 'network') return Promise.reject(original);
        return failure === 'http'
          ? { ok: false, status: 503 }
          : { ok: true, json: async () => { throw original; } };
      };
      const adapter = legacyOwnerAdapter(ownerBridge(host));
      const error: unknown = await runPromise<unknown, unknown>(mutation === 'replace'
        ? adapter.replaceWorldbook('Managed', null, [])
        : adapter.setWorldbookEntriesEnabled('Primary', [{ uid: 4, expectedEnabled: true, enabled: false }]))
        .catch((cause: unknown) => cause);
      const reason = failure === 'http' ? 'host-http-error' : failure === 'network' ? 'host-request-failed' : 'host-json-invalid';
      expect(error).toMatchObject({
        submission: 'not-submitted',
        diagnostic: { stage: 'apply-write', field: 'worldbook-entry', reason },
        cause: {
          ...NOT_SUBMITTED,
          cause: { reason, ...(failure === 'http' ? { providerStatus: 503 } : { cause: original }) },
        },
      });
      expect(host.writes).toEqual([]);
    },
  );

  it('rejects ambiguous raw Regex identities and stale merge locators before writing', async () => {
    // Host writes and requests this mutation makes; it must make none.
    const hostCalls: string[] = [];
    const writeExtensionField = () => { hostCalls.push('writeExtensionField'); };
    const rawRegexes = [
      { id: 'duplicate', scriptName: 'First' },
      { id: 'duplicate', scriptName: 'Second' },
    ];
    const source = ownerSource({
      fetch: () => { hostCalls.push('fetch'); },
      replaceTavernRegexes: () => { hostCalls.push('replaceTavernRegexes'); },
      SillyTavern: {
        getContext: () => ({
          characterId: 'current',
          characters: {
            current: {
              avatar: 'character.png',
              data: { extensions: { regex_scripts: rawRegexes } },
            },
          },
          getRequestHeaders: () => ({}),
          writeExtensionField,
        }),
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );
    const mutate = bridge.mutateWorkshopCharacterRegexes as (
      input: unknown,
    ) => Promise<void>;
    const precondition = () => ({
      target: { sessionIndex: 'current', avatar: 'character.png' },
      expectedRawRegexes: structuredClone(rawRegexes),
    });

    await expect(mutate({
      ...precondition(),
      removals: [],
      updates: [{
        id: 'duplicate',
        scriptName: 'First',
        expectedScriptName: 'First',
        expected: rawRegexes[0],
        mode: 'merge',
        fields: { disabled: false },
      }],
      managedOrderIds: [],
    })).rejects.toMatchObject(MUTATION_CONFLICT);
    rawRegexes.pop();
    rawRegexes.push({ id: 'duplicate', scriptName: 'Other name' });
    await expect(mutate({
      ...precondition(),
      removals: [{
        id: 'duplicate',
        scriptName: 'First',
        expected: rawRegexes[0],
      }],
      updates: [],
      managedOrderIds: [],
    })).rejects.toMatchObject(MUTATION_CONFLICT);
    rawRegexes.pop();
    await expect(mutate({
      ...precondition(),
      removals: [],
      updates: [{
        id: 'duplicate',
        scriptName: 'Stale name',
        expectedScriptName: 'Stale name',
        expected: rawRegexes[0],
        mode: 'merge',
        fields: { disabled: false },
      }],
      managedOrderIds: [],
    })).rejects.toMatchObject(MUTATION_CONFLICT);
    expect(hostCalls).toEqual([]);
  });

  it('checks character and raw target state again at the owner write boundary', async () => {
    const original = {
      id: 'managed',
      scriptName: 'Managed',
      disabled: false,
      hostOnly: { preserved: true },
    };
    const firstRegexes: Record<string, unknown>[] = [structuredClone(original)];
    const secondRegexes: unknown[] = [];
    let characterId = 1;
    // Host writes and requests this mutation makes; it must make none.
    const hostCalls: string[] = [];
    const writeExtensionField = async () => { hostCalls.push('writeExtensionField'); };
    const source = ownerSource({
      fetch: () => { hostCalls.push('fetch'); },
      SillyTavern: {
        getContext: () => ({
          characterId,
          characters: {
            1: {
              avatar: 'first.png',
              data: { extensions: { regex_scripts: firstRegexes } },
            },
            2: {
              avatar: 'second.png',
              data: { extensions: { regex_scripts: secondRegexes } },
            },
          },
          writeExtensionField,
        }),
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );
    const mutate = bridge.mutateWorkshopCharacterRegexes as (
      input: unknown,
    ) => Promise<void>;
    const capturePrecondition = () => ({
      target: {
        sessionIndex: characterId,
        avatar: characterId === 1 ? 'first.png' : 'second.png',
      },
      expectedRawRegexes: structuredClone(
        characterId === 1 ? firstRegexes : secondRegexes,
      ),
    });
    const replacement = {
      ...capturePrecondition(),
      removals: [],
      updates: [{
        id: 'managed',
        scriptName: 'Managed',
        expectedScriptName: 'Managed',
        expected: original,
        mode: 'replace',
        fields: { disabled: true },
      }],
      managedOrderIds: ['managed'],
    };

    await expect(mutate({
      ...replacement,
      updates: [{ ...replacement.updates[0], fields: { id: 'other' } }],
    })).rejects.toMatchObject(NOT_SUBMITTED);
    await expect(mutate({
      ...replacement,
      removals: [{ id: original.id, scriptName: original.scriptName, expected: original }],
    })).rejects.toMatchObject(NOT_SUBMITTED);
    characterId = 2;
    await expect(mutate(replacement)).rejects.toMatchObject(MUTATION_CONFLICT);
    characterId = 1;
    firstRegexes[0]!.disabled = true;
    await expect(mutate(replacement)).rejects.toMatchObject(MUTATION_CONFLICT);
    firstRegexes.splice(
      0,
      firstRegexes.length,
      structuredClone(original),
      { id: 'managed', scriptName: 'Other name' },
    );
    await expect(mutate({
      ...replacement,
      ...capturePrecondition(),
    })).rejects.toMatchObject(MUTATION_CONFLICT);
    firstRegexes.splice(0, 1, {
      id: 'new-managed',
      scriptName: 'Local collision',
    });
    await expect(mutate({
      ...capturePrecondition(),
      removals: [],
      updates: [{
        id: 'new-managed',
        scriptName: 'Workshop target',
        expectedScriptName: null,
        expected: null,
        mode: 'replace',
        fields: { disabled: false },
      }],
      managedOrderIds: ['new-managed'],
    })).rejects.toMatchObject({ ...MUTATION_CONFLICT, conflict: 'target-exists' });
    firstRegexes.splice(0, 1, {
      id: 'locally-changed-id',
      scriptName: 'Workshop target',
    });
    await expect(mutate({
      ...capturePrecondition(),
      removals: [],
      updates: [{
        id: 'new-managed',
        scriptName: 'Workshop target',
        expectedScriptName: original.scriptName,
        expected: original,
        mode: 'replace',
        fields: { disabled: false },
      }],
      managedOrderIds: ['new-managed'],
    })).rejects.toMatchObject(MUTATION_CONFLICT);
    expect(hostCalls).toEqual([]);
  });

  /** A first managed Regex write against one stored card, with every request it makes. */
  function firstRegexWrite(storedCard: { chat?: string; data: { description?: string; extensions: Record<string, unknown> } }) {
    const card = { current: structuredClone(storedCard) };
    const hostSteps: string[] = [];
    const loaded = () => ({
      avatar: 'character.png', chat: card.current.chat ?? 'generated-chat',
      data: structuredClone(card.current.data), json_data: JSON.stringify(card.current),
    });
    const characters = { 3: loaded() };
    const fetch = async (pathname: string, init: RequestInit) => {
      if (pathname === '/api/characters/merge-attributes') {
        hostSteps.push('merge');
        const body = JSON.parse(String(init.body)) as Readonly<{
          avatar: string;
          data: { extensions: { regex_scripts: unknown[] } };
        }>;
        expect(body.avatar).toBe('character.png');
        const { data } = card.current;
        card.current = { ...card.current, data: { ...data, extensions: { ...data.extensions, regex_scripts: body.data.extensions.regex_scripts } } };
        return { ok: true };
      }
      expect(pathname).toBe('/api/characters/get');
      expect(JSON.parse(String(init.body))).toEqual({ avatar_url: 'character.png' });
      return { ok: true, json: async () => structuredClone(card.current) };
    };
    const context: Record<string, unknown> = {
      characterId: 3,
      characters,
      extensionSettings: { disabledExtensions: [], character_allowed_regex: ['character.png'] },
      getRequestHeaders: () => ({}),
      getOneCharacter: async (avatar: string) => {
        hostSteps.push('refresh');
        expect(avatar).toBe('character.png');
        characters[3] = loaded();
      },
    };
    const bridge = createWorkshopTavernOwnerBridge(withRequiredOwnerCapabilities(ownerSource({
      fetch,
      SillyTavern: { getContext: () => context },
    })));
    const write = async () => {
      const capture = await (bridge.captureWorkshopCharacterRegexes as () => Promise<{
        target: { sessionIndex: number; avatar: string };
        rawRegexes: unknown[];
      }>)();
      await (bridge.mutateWorkshopCharacterRegexes as (input: unknown) => Promise<void>)({
        target: capture.target,
        expectedRawRegexes: capture.rawRegexes,
        removals: [],
        updates: [{
          id: 'first-install', scriptName: 'First install', expectedScriptName: null, expected: null,
          mode: 'replace', fields: { disabled: false },
        }],
        managedOrderIds: ['first-install'],
      });
    };
    /**
     * SillyTavern's next native edit (`charaFormatData`): the form's hidden
     * card JSON, or an empty card, is the base of the whole stored card, and
     * the visible fields replace theirs.
     */
    const nativeSave = (form: HTMLFormElement) => {
      const json = form.querySelector('input')!.value;
      const base = (json === '' ? {} : JSON.parse(json)) as { data?: Record<string, unknown> };
      card.current = { ...base, data: { extensions: {}, ...base.data, description: form.querySelector('textarea')!.value } };
    };
    return { card, hostSteps, write, nativeSave, characters, bridge };
  }

  it.each([false, true])('deletes a managed Regex without reordering survivors during maintenance (reset: %s)', async reset => {
    const regex_scripts = ['custom', 'managed', 'native'].map((id, index) => ({
      id: '01890d57-02d8-4cc1-98a1-123456789ab' + index, scriptName: id, placement: [2], replaceString: id,
    }));
    const host = firstRegexWrite({ data: { extensions: { regex_scripts } } });
    setCharacterEditorJsonData(host.characters[3].json_data);
    const adapter = adapterOf(host.bridge);
    const regexes = await runPromise(adapter.createReadScope().captureCharacterRegexes());
    const native = regexes.regexes[2]!;
    const bindings = { primary: null, additional: [] };
    const plan = {
      characterId: 'character.png', bindings, targetBindings: bindings, regexRemovals: [{ expected: regexes.regexes[1]! }], scriptRemovals: [], detaches: [], deletes: [],
      ...reset && { coreWorldbooks: [], coreScriptUpdates: [],
        coreRegexUpdates: [{ expected: native, regex: { ...native, replaceString: 'restored' } }] },
    };
    await runPromise(persistMaintenancePlan({
      adapter, plan, preflight: { regexes, books: new Map() },
      write: createApplyWriter(() => true, clock.port).write, stage: () => {},
    }));
    expect(host.card.current.data.extensions.regex_scripts).toMatchObject([
      regex_scripts[0], { scriptName: 'native', replaceString: reset ? 'restored' : 'native' },
    ]);
  });

  it.each([
    { stored: {}, selected: 'open-chat', expected: 'open-chat' },
    { stored: { chat: 'saved-chat' }, selected: 'open-chat', expected: 'saved-chat' },
    { stored: {}, selected: 'different-chat', expected: 'generated-chat' },
  ])('preserves only a still-selected temporary chat when reloading a card ($expected)', async ({ stored, selected, expected }) => {
    const host = firstRegexWrite({ ...stored, data: { extensions: {} } });
    host.characters[3].chat = 'open-chat';
    const editor = setCharacterEditorJsonData(host.characters[3].json_data);
    editor.form!.append(Object.assign(document.createElement('input'), { id: 'selected_chat_pole', value: selected }));

    await host.write();

    expect(host.characters[3].chat).toBe(expected);
    expect(JSON.parse(editor.value).chat).toBe(host.card.current.chat);
  });

  it.each([
    ['current', (stored: unknown) => JSON.stringify(stored)],
    // Another client changed the card's variables after SillyTavern filled the form.
    ['stale', (stored: unknown) => JSON.stringify({ data: { extensions: {
      ...(stored as { data: { extensions: object } }).data.extensions, tavern_helper: { scripts: [], variables: { level: 2 } },
    } } })],
    ['empty', () => ''],
  ] as const)('reconciles a %s editor form, so the next native save keeps every stored extension', async (_case, formFrom) => {
    const stored = { data: { extensions: { regex_scripts: rulesWithoutIds, tavern_helper: { scripts: [], variables: { level: 7 } } } } };
    const host = firstRegexWrite(stored);
    const editor = setCharacterEditorJsonData(formFrom(stored));

    await host.write();
    expect(host.hostSteps).toEqual(['merge', 'refresh']);
    host.nativeSave(editor.form!);

    expect(host.card.current).toStrictEqual({ data: {
      extensions: {
        regex_scripts: [...rulesWithoutIds, { id: 'first-install', scriptName: 'First install', disabled: false }],
        tavern_helper: { scripts: [], variables: { level: 7 } },
      },
      description: 'Unsaved draft',
    } });
  });

  it.each([
    ['another card', 'other.png'],
    ['a new card', null],
  ] as const)('leaves a form that edits %s as it is', async (_case, editedAvatar) => {
    const host = firstRegexWrite({ data: { extensions: { regex_scripts: [] } } });
    const formBefore = JSON.stringify({ data: { extensions: { other: true } } });
    const editor = setCharacterEditorJsonData(formBefore, editedAvatar);

    await host.write();

    expect(host.hostSteps).toEqual(['merge', 'refresh']);
    expect(editor.value).toBe(formBefore);
  });

  it.each(['legacy', 'apply'])('switches only selected raw Worldbook entries through %s writers', async (path) => {
    const currentData = {
      entries: {
        alpha: { uid: 1, disable: false, content: 'unrelated', unknown: { order: ['a', 'b'] } },
        primary: { uid: 7, disable: false, content: 'target', unknown: { nested: true } },
        omega: { uid: 9, disable: true, hostOnly: 42 },
      },
      hostMetadata: { preserve: ['all', 'of', 'this'] },
    };
    const before = structuredClone(currentData);
    const host = worldbookHost('Primary', currentData, { nativeWorldbooks: true });
    // The editor reload never settles; the write must not wait for it.
    const recordEditorReload = host.context.reloadWorldInfoEditor as (name: string) => void;
    host.context.reloadWorldInfoEditor = (name: string) => {
      recordEditorReload(name);
      return new Promise<never>(() => {});
    };

    await writersOf(host, path).setWorkshopWorldbookEntriesEnabled!(
      'Primary', [{ uid: 7, expectedEnabled: true, enabled: false }], JSON.stringify(currentData),
    );

    expect(currentData).toEqual(before);
    const saved = host.server.worldbooks.get('Primary') as typeof currentData;
    expect(saved).toEqual({
      ...before,
      entries: { ...before.entries, primary: { ...before.entries.primary, disable: true } },
    });
    expect(Object.keys(saved.entries)).toEqual(Object.keys(before.entries));
    expect(host.writes.map(({ operation, args }) => [operation, args[0]])).toEqual([
      ['editWorldbook', 'Primary'],
      ['reloadWorldInfoEditor', 'Primary'],
    ]);
    // The precheck proves the index entry once; the durable readback rereads content.
    expect(host.requestPaths()).toEqual(path === 'legacy' ? [
      '/api/settings/get',
      '/api/worldinfo/get',
      '/api/worldinfo/edit',
      '/api/worldinfo/get',
    ] : ['/api/worldinfo/edit']);
    expect(host.events.subscribed()).toEqual([]);
  });

  it.each([
    ['a duplicate UID', { entries: { one: { uid: 4, disable: false }, duplicate: { uid: 4, disable: true } } }, true],
    ['a stale enabled state', { entries: { one: { uid: 4, disable: false } } }, false],
    ['an absent book', null, true],
  ])('rejects %s before saving', async (_label, book, expectedEnabled) => {
    const host = ownerHost({ nativeWorldbooks: true });
    if (book !== null) host.server.worldbooks.set('Primary', book);

    await expect(ownerBridge(host).setWorkshopWorldbookEntriesEnabled!('Primary', [{
      uid: 4,
      expectedEnabled,
      enabled: false,
    }])).rejects.toMatchObject(MUTATION_CONFLICT);
    expect(host.writes).toEqual([]);
  });

  it.each([
    [true, 1],
    [1, 1],
    [3, 3],
  ] as const)('keeps persisted recursion delay %s at level %s through a Workshop rewrite', async (
    delayUntilRecursion,
    level,
  ) => {
    const before = { entries: { 1: persistedWorldbookEntry({ delayUntilRecursion }) } };
    const host = worldbookHost('Primary', before);
    const bridge = ownerBridge(host);

    const captured = await bridge.getWorldbook!('Primary');
    expect(captured).toMatchObject([{ recursion: { delay_until: level } }]);
    await expect(bridge.createOrReplaceWorldbook!(
      'Primary', captured, { render: 'debounced' }, before,
    )).resolves.toBe(false);
    expect(host.server.worldbooks.get('Primary')).toMatchObject({ entries: { 1: { delayUntilRecursion: level } } });
    await expect(bridge.getWorldbook!('Primary')).resolves.toEqual(captured);
  });

  it.each(['constant', 'vectorized', 'selective'])('preserves secondary key storage and the observable %s strategy', async (type) => {
    const before = { entries: { 1: persistedWorldbookEntry() } };
    const host = worldbookHost('Primary', before);
    const projected = projectedWorldbookEntry();
    const target = { ...projected, strategy: {
      type, keys: ['first'], keys_secondary: { logic: 'and_any', keys: ['secondary'] }, scan_depth: 'same_as_global',
    } };
    await ownerBridge(host).createOrReplaceWorldbook!('Primary', [target], { render: 'debounced' }, before);
    expect(host.server.worldbooks.get('Primary')).toMatchObject({ entries: { 1: {
      constant: type === 'constant', vectorized: type === 'vectorized', selective: type !== 'constant',
      keysecondary: ['secondary'], selectiveLogic: 0,
    } } });
    await expect(ownerBridge(host).getWorldbook!('Primary')).resolves.toMatchObject([{
      strategy: { type, keys_secondary: { keys: type === 'constant' ? [] : ['secondary'] } },
    }]);
  });

  it.each(['unreadable', 'changed'])('rejects a historical save whose persisted content is %s', async (outcome) => {
    const persistedData = { entries: { 1: persistedWorldbookEntry() } };
    const host = worldbookHost('Primary', persistedData);
    let worldbookReads = 0;
    host.hooks.respond = (request) => {
      if (request.pathname !== '/api/worldinfo/get') return undefined;
      worldbookReads += 1;
      if (worldbookReads === 1) return undefined;
      return outcome === 'unreadable' ? { ok: false, status: 503 } : jsonResponse({ entries: {} });
    };
    const bridge = ownerBridge(host);

    await expect(bridge.createOrReplaceWorldbook!(
      'Primary', [projectedWorldbookEntry()], { render: 'debounced' }, persistedData,
    )).rejects.toMatchObject(outcome === 'unreadable'
      ? { reason: 'host-http-error', providerStatus: 503 }
      : { reason: 'readback-mismatch' });
    expect(host.requestPaths().filter((path) => path === '/api/worldinfo/edit')).toHaveLength(1);
    expect(worldbookReads).toBe(2);
  });
});

/** Counts whole-collection encodings: every array JSON.stringify receives while `run` runs. */
async function collectionEncodings(run: () => Promise<unknown>): Promise<number> {
  const stringify = vi.spyOn(JSON, 'stringify');
  try {
    await run();
    return stringify.mock.calls.filter(([value]) => Array.isArray(value)).length;
  } finally {
    stringify.mockRestore();
  }
}

describe('Workshop Tavern owner bridge character Regex comparison and mutation', () => {
  /** A card whose rules carry large distinct replacement strings, as stock cards do. */
  function largeRegexCard() {
    const rules: Record<string, unknown>[] = Array.from({ length: 40 }, (_, index) => ({
      id: `rule-${index}`,
      scriptName: `Rule ${index}`,
      findRegex: `/rule-${index}/g`,
      replaceString: `${index}:${'x'.repeat(20_000)}`,
      disabled: false,
      unknown: { nested: [index] },
    }));
    rules.push({ id: 'managed', scriptName: 'Managed', disabled: false, replaceString: 'managed' });
    let persistedRegexes = JSON.parse(JSON.stringify(rules)) as unknown[];
    const merges: string[] = [];
    let onRead: (() => void) | null = null;
    /** Reads the merge request as the server stores it, before parsing. */
    let onMerge: ((body: string) => string) | null = null;
    const fetch = async (pathname: string, init: RequestInit) => {
      if (pathname === '/api/characters/merge-attributes') {
        const body = onMerge === null ? String(init.body) : onMerge(String(init.body));
        merges.push(body);
        persistedRegexes = (JSON.parse(body) as { data: { extensions: { regex_scripts: unknown[] } } })
          .data.extensions.regex_scripts;
        return { ok: true };
      }
      const response = JSON.stringify({ data: { extensions: { regex_scripts: persistedRegexes } } });
      onRead?.();
      return { ok: true, json: async () => JSON.parse(response) as unknown };
    };
    const live: { regexes: Record<string, unknown>[] } = { regexes: structuredClone(rules) };
    const loadedCard = () => {
      const data = { extensions: { regex_scripts: live.regexes } };
      return { avatar: 'character.png', data, json_data: JSON.stringify({ data }) };
    };
    const context: Record<string, unknown> = {
      characterId: 2,
      characters: { 2: loadedCard() },
      extensionSettings: { disabledExtensions: [], character_allowed_regex: ['character.png'] },
      getRequestHeaders: () => ({}),
      getOneCharacter: async () => {
        live.regexes = structuredClone(persistedRegexes) as Record<string, unknown>[];
        (context.characters as Record<number, unknown>)[2] = loadedCard();
      },
    };
    setCharacterEditorJsonData(loadedCard().json_data);
    const bridge = createWorkshopTavernOwnerBridge(withRequiredOwnerCapabilities(ownerSource({
      fetch,
      SillyTavern: { getContext: () => context },
    })));
    return {
      rules,
      live,
      merges,
      persisted: () => persistedRegexes,
      setOnRead: (callback: (() => void) | null) => { onRead = callback; },
      setOnMerge: (callback: ((body: string) => string) | null) => { onMerge = callback; },
      capture: () => (bridge.captureWorkshopCharacterRegexes as () => Promise<{
        target: { sessionIndex: number; avatar: string };
        rawRegexes: Record<string, unknown>[];
      }>)(),
      mutate: bridge.mutateWorkshopCharacterRegexes as (input: unknown) => Promise<void>,
    };
  }

  function toggleManaged(
    capture: Readonly<{ target: unknown; rawRegexes: readonly Record<string, unknown>[] }>,
  ) {
    return {
      target: capture.target,
      expectedRawRegexes: capture.rawRegexes,
      removals: [],
      updates: [{
        id: 'managed',
        scriptName: 'Managed',
        expectedScriptName: 'Managed',
        expected: capture.rawRegexes.at(-1),
        mode: 'merge',
        fields: { disabled: true },
      }],
      managedOrderIds: ['managed'],
    };
  }

  it('captures and toggles one rule of an equal collection with one detached encoding', async () => {
    const card = largeRegexCard();
    let capture: Awaited<ReturnType<typeof card.capture>> | undefined;
    expect(await collectionEncodings(async () => { capture = await card.capture(); })).toBe(0);
    // The capture is the scope's own response, frozen rather than copied.
    expect(Object.isFrozen(capture!.rawRegexes[0]!.unknown)).toBe(true);
    expect(() => { (capture!.rawRegexes[0]! as { disabled: boolean }).disabled = true; }).toThrow(TypeError);

    expect(await collectionEncodings(() => card.mutate(toggleManaged(capture!)))).toBe(1);
    expect(card.persisted()).toEqual([...card.rules.slice(0, -1), { ...card.rules.at(-1), disabled: true }]);
  });

  it.each([
    ['the first rule\'s first field', (regexes: Record<string, unknown>[]) => { regexes[0]!.id = 'edited'; }],
    ['the last rule\'s last field', (regexes: Record<string, unknown>[]) => { regexes.at(-1)!.replaceString = 'edited'; }],
  ])('refuses a live edit of %s made while the pre-write read is in flight', async (_case, edit) => {
    const card = largeRegexCard();
    const capture = await card.capture();
    card.setOnRead(() => edit(card.live.regexes));

    await expect(card.mutate(toggleManaged(capture))).rejects.toMatchObject(MUTATION_CONFLICT);
    expect(card.merges).toEqual([]);
  });

  it('keeps the reviewed target when the submitted payload is changed in place', async () => {
    const card = largeRegexCard();
    const capture = await card.capture();
    const stringify = JSON.stringify.bind(JSON);
    const changed: boolean[] = [];
    // A host that rewrites the payload object while encoding it, as a sloppy-mode setter would.
    const spy = vi.spyOn(JSON, 'stringify').mockImplementation((...args: Parameters<typeof JSON.stringify>) => {
      const [value] = args as [unknown];
      const request = value as { avatar?: unknown; data?: { extensions?: { regex_scripts?: unknown[] } } } | null;
      const regexes = request?.avatar === 'character.png' ? request.data?.extensions?.regex_scripts : undefined;
      if (Array.isArray(regexes)) {
        changed.push(Reflect.set(regexes[0] as object, 'replaceString', 'host'));
        changed.push(Reflect.set(regexes, 0, { id: 'host' }));
      }
      return stringify(...args);
    });
    try {
      await card.mutate(toggleManaged(capture));
    } finally {
      spy.mockRestore();
    }

    expect(changed).toEqual([false, false]);
    expect(card.persisted()).toEqual([...card.rules.slice(0, -1), { ...card.rules.at(-1), disabled: true }]);
  });

  it('still detects a server that stores something other than the submitted target', async () => {
    const card = largeRegexCard();
    const capture = await card.capture();
    card.setOnMerge(body => body.replace('"disabled":true', '"disabled":false'));

    await expect(card.mutate(toggleManaged(capture))).rejects.toMatchObject({ reason: 'character-response-invalid' });
    expect(card.merges).toHaveLength(1);
  });
});

describe('Workshop Tavern owner bridge character scripts', () => {
  const scriptId = '9a0c3d5e-7f1b-4d2a-8c3e-5f7a9b1c3d5e';
  const stored = {
    type: 'script',
    enabled: true,
    name: 'Player notes',
    id: scriptId,
    content: 'console.info("notes");',
    info: '',
    button: { enabled: true, buttons: [] },
    data: { notes: [] },
    export_with: { data: true, button: true },
  };

  function scriptBridge(
    options: Parameters<typeof createTavernHelperHostFixture>[0] = {},
    bridgeOptions: Readonly<{ signal?: AbortSignal }> = {},
  ) {
    const host = createTavernHelperHostFixture({ tavernHelper: { scripts: [stored] }, ...options });
    const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, undefined, { ...bridgeOptions, timers: clock.port });
    return { host, adapter: adapterOf(bridge) };
  }

  it('offers script capabilities only with Helper\'s collection API', () => {
    const { host } = scriptBridge();
    const source = host.window as unknown as Record<string, unknown>;
    const withoutApi = { ...source } as Record<string, unknown>;
    delete withoutApi.replaceScriptTrees;
    const bridge = createWorkshopTavernOwnerBridge(withoutApi as unknown as Window);
    expect(bridge).not.toHaveProperty('captureWorkshopCharacterScripts');
    expect(bridge).not.toHaveProperty('mutateWorkshopCharacterScripts');
    expect(bridge).not.toHaveProperty('captureWorkshopScriptExecution');
    expect(createWorkshopTavernOwnerBridge(host.window)).toHaveProperty('mutateWorkshopCharacterScripts');
  });

  it('captures the persisted collection and the IDs Helper reserves elsewhere', async () => {
    const { adapter } = scriptBridge({
      globalScripts: [{ ...stored, id: 'global-script' }],
      presetScripts: [{
        type: 'folder', id: 'preset-folder', name: 'Preset tools',
        scripts: [{ ...stored, id: 'preset-script' }],
      }],
    });
    await expect(runPromise(adapter.captureCharacterScripts())).resolves.toMatchObject({
      target: { sessionIndex: 0, avatar: 'character-avatar.png' },
      rawTrees: [stored],
      trees: [{ kind: 'script', script: { id: scriptId, data: { notes: [] } } }],
      hostScriptIds: ['global-script', 'preset-folder', 'preset-script'],
      containerWritable: true,
    });
  });

  it('separates stored state from an unsaved switch without losing observations', async () => {
    const { host, adapter } = scriptBridge();
    const release = host.helper.holdSaves();
    const typed = host.helper.nextHeldSave();
    host.helper.replaceScriptData(scriptId, { notes: ['typed'] });
    await typed;
    // Persistence is the captured value while Helper's save is in flight.
    await expect(runPromise(adapter.captureCharacterScripts())).resolves.toMatchObject({
      rawTrees: [stored],
    });

    const switched = host.helper.nextHeldSave();
    host.helper.setEnabled(scriptId, false);
    await switched;
    await expect(runPromise(adapter.captureCharacterScripts())).resolves.toMatchObject({
      synchronized: false,
      trees: [{ kind: 'script', script: { id: scriptId, enabled: true } }],
    });

    release();
    await host.helper.settle();
    await expect(runPromise(adapter.captureCharacterScripts())).resolves.toMatchObject({
      rawTrees: [{ ...stored, enabled: false, data: { notes: ['typed'] } }],
    });
  });

  it('captures valid siblings and identifies the invalid script', async () => {
    const invalid = { ...stored, id: 'bad', name: 'Broken tool', button: { buttons: [{ name: 'Run', visible: 'yes' }] } };
    const { adapter } = scriptBridge({ tavernHelper: { scripts: [stored, invalid, { ...stored, id: 'after' }] } });
    await expect(runPromise(adapter.captureCharacterScripts())).resolves.toMatchObject({
      rawTrees: [stored, invalid, { ...stored, id: 'after' }],
      trees: [{ kind: 'script', script: { id: scriptId } }, { kind: 'script', script: { id: 'after' } }],
      unusableItems: [{ position: 2, id: 'bad', name: 'Broken tool' }],
    });
  });

  it.each([
    ['an oversized ID', 'x'.repeat(257)],
    ['a non-I-JSON ID', 'bad\ud800'],
  ])('preserves an item with %s when switching a different script', async (_case, id) => {
    const unobserved = { ...stored, id, data: { notes: ['preserve'] } };
    const { host, adapter } = scriptBridge({ tavernHelper: { scripts: [stored, unobserved] } });
    const capture = (await runPromise(adapter.captureCharacterScripts()))!;
    expect(capture.unusableItems).toMatchObject([{ position: 2 }]);
    await runPromise(adapter.mutateCharacterScripts({ target: capture.target, expectedRawTrees: capture.rawTrees,
      removals: [], updates: [{ kind: 'enabled', id: scriptId, enabled: false }] }));
    await host.helper.settle();
    expect(host.server.read().data.extensions.tavern_helper).toEqual({ scripts: [{ ...stored, enabled: false }, unobserved], variables: {} });
  });

  it.each([true, false])('keeps capture synchronized through folder runtime changes (explicit defaults: %s)', async (explicitDefaults) => {
    const { type, ...nested } = stored;
    const folder = { type: 'folder', id: 'tools',
      ...(explicitDefaults ? { enabled: true, name: 'Tools', icon: 'fa-solid fa-folder', color: '#e18a24' } : {}), scripts: [
        { ...stored, id: 'x'.repeat(257) }, { ...nested, ...(explicitDefaults ? { type } : {}), id: 'nested-good' },
      ] };
    const { host, adapter } = scriptBridge({ tavernHelper: { scripts: [stored, folder] } });
    const release = host.helper.holdSaves();
    try {
      const held = host.helper.nextHeldSave();
      host.helper.replaceScriptData('nested-good', { notes: ['unsaved runtime state'] });
      await held;
      await expect(runPromise(adapter.captureCharacterScripts())).resolves.toMatchObject({
        synchronized: true,
        unusableItems: [{ position: 2, name: stored.name }],
      });
    } finally { release(); await host.helper.settle(); }
  });

  it('refuses activation before saving if Helper would strip a failed item\'s raw fields', async () => {
    const unobserved = { ...stored, id: 'x'.repeat(257), future_field: { keep: true } };
    const { host, adapter } = scriptBridge({ tavernHelper: { scripts: [stored, unobserved] } });
    const capture = (await runPromise(adapter.captureCharacterScripts()))!;
    await expect(runPromise(adapter.mutateCharacterScripts({ target: capture.target, expectedRawTrees: capture.rawTrees,
      removals: [], updates: [{ kind: 'enabled', id: scriptId, enabled: false }] }))).rejects.toMatchObject({
      submission: 'not-submitted', diagnostic: { field: 'character-scripts', reason: 'target-scripts-not-writable' },
    });
    expect(host.merges).toEqual([]);
    expect(host.server.read().data.extensions.tavern_helper).toEqual({ scripts: [stored, unobserved] });
  });

  it('retains character observations when an auxiliary ID scope cannot be read', async () => {
    const { host } = scriptBridge();
    const getScriptTrees = (host.window as unknown as { getScriptTrees: (option: { type: string }) => unknown }).getScriptTrees;
    Object.assign(host.window, { getScriptTrees: (option: { type: string }) => {
      if (option.type === 'preset') throw new Error('Preset unavailable');
      return getScriptTrees(option);
    } });
    const adapter = createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(host.window));
    await expect(runPromise(adapter.captureCharacterScripts())).resolves.toMatchObject({
      hostScriptIdsComplete: false, trees: [{ kind: 'script', script: { id: scriptId } }],
    });
  });

  it('isolates a non-cloneable runtime value to its own script', async () => {
    const invalid = { ...stored, id: 'runtime-data', data: { callback: () => undefined } };
    const raw = [stored, invalid, { ...stored, id: 'after' }];
    const { host, adapter } = scriptBridge();
    host.context.characters[0]!.data.extensions.tavern_helper = {
      scripts: raw,
    };
    Object.assign(host.window, { structuredClone });
    const scope = adapter.createReadScope({ freshness: 'session' });
    try {
      const capture = (await runPromise(scope.captureCharacterScripts()))!;
      expect(capture.trees.flatMap(item => item.kind === 'script' ? [item.script.id] : []))
        .toEqual([scriptId, 'after']);
      expect(capture.unusableItems).toMatchObject([{ id: 'runtime-data', position: 2 }]);
      expect(capture.rawTrees).toEqual(raw);
    } finally { scope.close(); }
  });

  it('rejects conflicting script writes before touching the stored collection', async () => {
    const { host, adapter } = scriptBridge();
    const capture = (await runPromise(adapter.captureCharacterScripts()))!;
    const before = host.server.read();
    const failure = await runPromise(adapter.mutateCharacterScripts({
      target: capture.target,
      expectedRawTrees: capture.rawTrees,
      removals: [scriptId],
      updates: [{ kind: 'enabled', id: scriptId, enabled: false }],
    })).catch((error: unknown) => error);
    expect(failure).toMatchObject({ submission: 'not-submitted' });
    expect(host.server.read()).toEqual(before);
  });

  it('merges a switch change into the stored script, keeping its saved state', async () => {
    const { host, adapter } = scriptBridge({
      tavernHelper: { scripts: [{ ...stored, data: { notes: ['saved'] } }], variables: { mood: 'calm' } },
    });
    const capture = await runPromise(adapter.captureCharacterScripts());
    if (capture === null) throw new TypeError('Expected script capture');

    await runPromise(adapter.mutateCharacterScripts({
      target: capture.target,
      expectedRawTrees: capture.rawTrees,
      removals: [],
      updates: [{ kind: 'enabled', id: scriptId, enabled: false }],
    }));

    expect(host.server.read().data.extensions.tavern_helper).toEqual({
      scripts: [{ ...stored, enabled: false, data: { notes: ['saved'] } }],
      variables: { mood: 'calm' },
    });
    expect(host.helper.runningScripts()).toEqual([]);
  });

  it('captures the stored collection as the response it read, frozen instead of copied', async () => {
    const { host, adapter } = scriptBridge();
    const clone = vi.spyOn(host.window as unknown as { structuredClone(value: unknown): unknown }, 'structuredClone');

    const capture = (await runPromise(adapter.captureCharacterScripts()))!;

    expect(clone).not.toHaveBeenCalled();
    expect(capture.rawTrees).toEqual([stored]);
    const tree = capture.rawTrees[0] as typeof stored;
    expect(Object.isFrozen(tree.button.buttons)).toBe(true);
    expect(() => { (tree as { enabled: boolean }).enabled = false; }).toThrow(TypeError);
  });

  it('toggles one script of a large collection without encoding the collection again', async () => {
    const large = Array.from({ length: 6 }, (_, index) => ({
      ...stored,
      id: `${scriptId.slice(0, -1)}${index}`,
      name: `Large ${index}`,
      content: `${index}:${'x'.repeat(100_000)}`,
    }));
    const { host, adapter } = scriptBridge({ tavernHelper: { scripts: [stored, ...large] } });
    const capture = (await runPromise(adapter.captureCharacterScripts()))!;
    const activate = vi.spyOn(host.window as unknown as { replaceScriptTrees(trees: unknown, options: unknown): void }, 'replaceScriptTrees');

    expect(await collectionEncodings(() => runPromise(adapter.mutateCharacterScripts({
      target: capture.target,
      expectedRawTrees: capture.rawTrees,
      removals: [],
      updates: [{ kind: 'enabled', id: scriptId, enabled: false }],
    })))).toBe(0);

    expect(host.server.read().data.extensions.tavern_helper).toMatchObject({ scripts: [{ ...stored, enabled: false }, ...large] });
    // Helper receives its own copy, which it may change.
    const [handedOff] = activate.mock.calls[0]! as [unknown[], unknown];
    expect(Object.isFrozen(handedOff[1])).toBe(false);
  });

  it('does not confirm activation when Helper\'s setter changes the collection it receives', async () => {
    const { host, adapter } = scriptBridge();
    const capture = (await runPromise(adapter.captureCharacterScripts()))!;
    const helperWindow = host.window as unknown as { replaceScriptTrees(trees: unknown[], options: unknown): void };
    const setter = helperWindow.replaceScriptTrees.bind(helperWindow);
    const activate = vi.spyOn(helperWindow, 'replaceScriptTrees').mockImplementation((trees, options) => {
      (trees[0] as { content: string }).content = 'rewritten';
      setter(trees, options);
    });

    const failure = await runPromise(adapter.mutateCharacterScripts({
      target: capture.target,
      expectedRawTrees: capture.rawTrees,
      removals: [],
      updates: [{ kind: 'enabled', id: scriptId, enabled: false }],
    })).catch((error: unknown) => error);

    expect(failure).toMatchObject({ diagnostic: { reason: 'character-scripts-unsynchronized' } });
    expect(activate).toHaveBeenCalledOnce();
    await host.helper.settle();
  });

  it('gives a stale editor form the confirmed card without reselecting the character', async () => {
    const { host, adapter } = scriptBridge({ tavernHelper: { scripts: [stored], variables: { mood: 'calm' } } });
    const capture = (await runPromise(adapter.captureCharacterScripts()))!;
    const activate = vi.spyOn(host.window as unknown as { replaceScriptTrees(trees: unknown, options: unknown): void }, 'replaceScriptTrees');
    // Hidden fields the form holds beyond the stored card are replaced; the visible draft stays.
    host.editor.field.value = JSON.stringify({ draft: 'stale', data: { extensions: { other: { stale: true } } } });
    host.editor.description.value = 'Unsaved draft';

    await runPromise(adapter.mutateCharacterScripts({ target: capture.target, expectedRawTrees: capture.rawTrees,
      removals: [], updates: [{ kind: 'enabled', id: scriptId, enabled: false }] }));

    expect(host.editor.field.value).toBe(host.context.characters[0]!.json_data);
    expect(JSON.parse(host.editor.field.value)).toEqual({ data: { extensions: {
      world: '', tavern_helper: { scripts: [{ ...stored, enabled: false }], variables: { mood: 'calm' } },
    } } });
    expect(host.editor.description.value).toBe('Unsaved draft');
    expect(host.context.selectCharacterById).not.toHaveBeenCalled();
    expect(host.context.reloadCurrentChat).not.toHaveBeenCalled();
    expect(host.merges).toHaveLength(1);
    expect(activate).toHaveBeenCalledOnce();
    expect(clock.pending()).toBe(0);
  });

  it.each([
    // Stored and loaded variables changed after SillyTavern filled the form.
    ['a stale form', 'toggle', (field: HTMLInputElement) => {
      const form = JSON.parse(field.value) as { data: { extensions: { tavern_helper: { variables: object } } } };
      form.data.extensions.tavern_helper.variables = { level: 2 };
      field.value = JSON.stringify(form);
    }],
    ['an empty form', 'remove the last script', (field: HTMLInputElement) => { field.value = ''; }],
  ] as const)('keeps Helper variables through the next native save after %s', async (_case, change, breakForm) => {
    const { host, adapter } = scriptBridge({ tavernHelper: { scripts: [stored], variables: { level: 7 } } });
    const capture = (await runPromise(adapter.captureCharacterScripts()))!;
    breakForm(host.editor.field);
    host.editor.description.value = 'Unsaved draft';

    await runPromise(adapter.mutateCharacterScripts(change === 'toggle'
      ? { target: capture.target, expectedRawTrees: capture.rawTrees, removals: [], updates: [{ kind: 'enabled', id: scriptId, enabled: false }] }
      : { target: capture.target, expectedRawTrees: capture.rawTrees, removals: [scriptId], updates: [] }));
    await host.helper.settle();
    host.editor.nativeSave();

    expect(host.server.read().data).toEqual({
      extensions: { world: '', tavern_helper: {
        scripts: change === 'toggle' ? [{ ...stored, enabled: false }] : [], variables: { level: 7 },
      } },
      description: 'Unsaved draft',
    });
  });

  it('refuses a script write without an editor form before submission', async () => {
    const { host, adapter } = scriptBridge();
    const capture = (await runPromise(adapter.captureCharacterScripts()))!;
    host.editor.form.remove();
    const failure = await runPromise(adapter.mutateCharacterScripts({ target: capture.target, expectedRawTrees: capture.rawTrees,
      removals: [], updates: [{ kind: 'enabled', id: scriptId, enabled: false }] })).catch((error: unknown) => error);
    expect(failure).toMatchObject({ submission: 'not-submitted', diagnostic: { reason: 'character-response-invalid' } });
    expect(readHostFailureEvidence(failure)).toMatchObject({ hostOperation: 'refreshCharacterEditor', hostPhase: 'editor-unavailable' });
    expect(host.merges).toEqual([]);
    expect(host.helper.runningScripts()).toEqual([{ id: scriptId, content: stored.content }]);
  });

  it('identifies a stalled character read after a script removal without submitting the removal again', async () => {
    const { host, adapter } = scriptBridge();
    const capture = (await runPromise(adapter.captureCharacterScripts()))!;
    let confirming: AbortSignal | null | undefined;
    host.server.afterMerge = () => {
      vi.spyOn(host.window, 'fetch').mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
        confirming = init?.signal;
        confirming?.addEventListener('abort', () => reject(confirming?.reason), { once: true });
      }));
    };
    const result = runPromise(adapter.mutateCharacterScripts({
      target: capture.target, expectedRawTrees: capture.rawTrees, removals: [scriptId], updates: [],
    })).catch((error: unknown) => error);
    await vi.waitFor(() => expect(confirming).toBeTruthy());
    clock.advance(HOST_READ_TIMEOUT_MS);

    const failure = await result;
    expect(failure).toMatchObject({ submission: 'unknown', diagnostic: { reason: 'host-operation-timeout' } });
    expect(readHostFailureEvidence(failure)).toMatchObject({
      hostOperation: 'readPersistedCharacter',
      reads: [{ endpoint: 'character', phase: 'awaiting-response', elapsedMs: HOST_READ_TIMEOUT_MS }],
    });
    expect(confirming?.aborted).toBe(true);
    expect(host.merges).toHaveLength(1);
  });

  /** Stores a disabled script, then lets the write deadline refuse Helper activation. */
  async function storedButNotActivated() {
    const { host, adapter } = scriptBridge();
    const capture = (await runPromise(adapter.captureCharacterScripts()))!;
    let expired = false;
    host.server.afterMerge = () => { expired = true; };
    const assertCanSubmit = () => {
      if (expired) throw new TypeError('Host write deadline expired before submission');
    };
    const late = await runPromise(adapter.mutateCharacterScripts({ target: capture.target, expectedRawTrees: capture.rawTrees,
      removals: [], updates: [{ kind: 'enabled', id: scriptId, enabled: false }] }, assertCanSubmit))
      .then(() => null, (error: unknown) => error);
    return { host, adapter, late };
  }

  /** The mutation an apply sends when nothing changed but Helper must load the stored collection. */
  async function activationOnly(adapter: ReturnType<typeof scriptBridge>['adapter']) {
    const capture = (await runPromise(adapter.captureCharacterScripts({ compareActive: true })))!;
    return { capture, mutation: { target: capture.target, expectedRawTrees: capture.rawTrees, removals: [], updates: [] } };
  }

  it('refuses Helper activation once the write deadline passed during the write', async () => {
    const { host, late } = await storedButNotActivated();

    expect(late).toMatchObject({ submission: 'unknown' });
    expect((late as Error).cause).toEqual(new TypeError('Host write deadline expired before submission'));
    expect(host.server.read().data.extensions.tavern_helper).toMatchObject({ scripts: [{ ...stored, enabled: false }] });
    expect(host.loadedCard().data.extensions.tavern_helper).toMatchObject({ scripts: [{ ...stored, enabled: false }] });
    expect(host.helper.runningScripts()).toEqual([{ id: scriptId, content: stored.content }]);
  });

  it('compares Helper\'s collection with the stored one only when asked', async () => {
    const { adapter } = scriptBridge();
    await expect(runPromise(adapter.captureCharacterScripts())).resolves.not.toHaveProperty('activeMatchesStored');
    await expect(runPromise(adapter.captureCharacterScripts({ compareActive: true }))).resolves
      .toMatchObject({ activeMatchesStored: true });

    const stale = await storedButNotActivated();
    await expect(runPromise(stale.adapter.captureCharacterScripts({ compareActive: true }))).resolves
      .toMatchObject({ rawTrees: [{ enabled: false }], synchronized: true, activeMatchesStored: false });
  });

  it('ignores the state running scripts rewrite when comparing Helper\'s collection', async () => {
    const { host, adapter } = scriptBridge();
    const release = host.helper.holdSaves();
    host.helper.replaceScriptData(scriptId, { notes: ['unsaved'] });
    await host.helper.nextHeldSave();

    await expect(runPromise(adapter.captureCharacterScripts({ compareActive: true }))).resolves
      .toMatchObject({ activeMatchesStored: true });
    release();
    await host.helper.settle();
  });

  it('reports a Helper collection it cannot read as not activated', async () => {
    const { host, adapter } = scriptBridge();
    (host.window as unknown as Record<string, unknown>).getScriptTrees = () => { throw new Error('store unavailable'); };

    await expect(runPromise(adapter.captureCharacterScripts({ compareActive: true }))).resolves
      .toMatchObject({ rawTrees: [stored], activeMatchesStored: false });
  });

  it('has Helper load an already stored collection without writing it again', async () => {
    const { host, adapter } = await storedButNotActivated();
    const { mutation } = await activationOnly(adapter);
    const assertCanSubmit = vi.fn();

    await runPromise(adapter.mutateCharacterScripts(mutation, assertCanSubmit));

    expect(assertCanSubmit).toHaveBeenCalled();
    expect(host.merges).toHaveLength(1);
    expect(host.helper.runningScripts()).toEqual([]);
    await host.helper.settle();
    expect(host.server.read().data.extensions.tavern_helper).toMatchObject({ scripts: [{ ...stored, enabled: false }] });
    await expect(runPromise(adapter.captureCharacterScripts({ compareActive: true }))).resolves
      .toMatchObject({ activeMatchesStored: true });
  });

  it('has Helper load a stored collection only before the write deadline', async () => {
    const { host, adapter } = await storedButNotActivated();
    const { mutation } = await activationOnly(adapter);

    const failure = await runPromise(adapter.mutateCharacterScripts(mutation, () => {
      throw new TypeError('Host write deadline expired before submission');
    })).catch((error: unknown) => error);

    expect(failure).toMatchObject({ submission: 'not-submitted' });
    expect(host.helper.runningScripts()).toEqual([{ id: scriptId, content: stored.content }]);
  });

  it('keeps Helper\'s collection when the loaded card holds an unsaved edit', async () => {
    const { host, adapter } = await storedButNotActivated();
    const { mutation } = await activationOnly(adapter);
    const release = host.helper.holdSaves();
    // A running script saves its data: Helper's save carries its whole collection.
    host.helper.replaceScriptData(scriptId, { notes: ['unsaved'] });
    await host.helper.nextHeldSave();

    const failure = await runPromise(adapter.mutateCharacterScripts(mutation)).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkshopTavernMutationConflictError);
    expect(failure).toMatchObject({ conflict: 'cache-diverged' });
    expect(host.merges).toHaveLength(1);
    expect(host.helper.characterTrees()).toMatchObject([{ id: scriptId, enabled: true, data: { notes: ['unsaved'] } }]);
    release();
    await host.helper.settle();
  });

  it('refuses to have Helper load a collection captured for another character', async () => {
    const { host, adapter } = await storedButNotActivated();
    const { mutation } = await activationOnly(adapter);

    const failure = await runPromise(adapter.mutateCharacterScripts({
      ...mutation, target: { ...mutation.target, avatar: 'another.png' },
    })).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkshopTavernMutationConflictError);
    expect(host.helper.runningScripts()).toEqual([{ id: scriptId, content: stored.content }]);
  });

  it('refuses an entry-list settings field before any request', async () => {
    const { host, adapter } = scriptBridge({
      tavernHelper: [['scripts', [stored]], ['variables', {}]],
    });
    const capture = await runPromise(adapter.captureCharacterScripts());
    if (capture === null) throw new TypeError('Expected script capture');
    // Capture reads the collection and reports the field for preparation.
    expect(capture).toMatchObject({ rawTrees: [stored], containerWritable: false });

    const failure = await runPromise(adapter.mutateCharacterScripts({
      target: capture.target,
      expectedRawTrees: capture.rawTrees,
      removals: [scriptId],
      updates: [],
    })).catch((error: unknown) => error);

    expect(failure).toMatchObject({
      submission: 'not-submitted',
      diagnostic: { field: 'character-scripts', reason: 'target-scripts-not-writable' },
    });
    expect(host.merges).toEqual([]);
  });

  it('reads Helper\'s character switch, or nothing without Helper settings', async () => {
    const enabled = scriptBridge();
    await expect(runPromise(enabled.adapter.readEnvironment())).resolves.toMatchObject({
      environment: { scriptExecution: { characterEnabled: true } },
      coverage: { scriptExecution: true },
    });
    const disabled = scriptBridge({ characterScriptsEnabled: false });
    await expect(runPromise(disabled.adapter.readEnvironment())).resolves.toMatchObject({
      environment: { scriptExecution: { characterEnabled: false } },
    });
    delete disabled.host.context.extensionSettings.tavern_helper;
    await expect(runPromise(disabled.adapter.readEnvironment())).resolves.toMatchObject({
      environment: { scriptExecution: { characterEnabled: false } },
      coverage: { scriptExecution: true },
    });
  });

  it.each([
    ['4.9.3', 'the display name'],
    ['4.11.3', 'the avatar'],
  ])('reads the switch Helper %s grants by %s, where the two differ', async (helperVersion) => {
    const { host, adapter } = scriptBridge({ helperVersion, characterScriptsEnabled: false });
    expect(host.loadedCard()).toMatchObject({ name: 'Character', avatar: 'character-avatar.png' });
    await expect(runPromise(adapter.readEnvironment())).resolves.toMatchObject({
      environment: { scriptExecution: { characterEnabled: false } },
    });
    expect(host.helper.runningScripts()).toEqual([]);

    // The user accepts Helper's embedded-script prompt.
    host.helper.setCharacterScriptsEnabled(true);
    await expect(runPromise(adapter.readEnvironment())).resolves.toMatchObject({
      environment: { scriptExecution: { characterEnabled: true } },
      coverage: { scriptExecution: true },
    });
    expect(host.helper.runningScripts()).toEqual([{ id: scriptId, content: stored.content }]);
  });

  it.each([
    ['an avatar a later release left for Helper 4.9.3', '4.9.3', ['character-avatar.png'], false],
    ['a display name left for Helper 4.11.3', '4.11.3', ['Character'], false],
    ['a name an earlier release stored, which Helper 4.11.3 reads as an avatar', '4.11.3', ['character-avatar'], true],
  ])('agrees with the scripts Helper runs for %s', async (_case, helperVersion, enabledCharacters, running) => {
    const { host, adapter } = scriptBridge({ helperVersion, enabledCharacters });
    await expect(runPromise(adapter.readEnvironment())).resolves.toMatchObject({
      environment: { scriptExecution: { characterEnabled: running } },
    });
    expect(host.helper.runningScripts().length > 0).toBe(running);
    expect(host.context.extensionSettings).toMatchObject({
      tavern_helper: { script: { enabled: { characters: enabledCharacters } } },
    });
  });

  it('neither states the switch nor writes scripts when Helper 4.9.3 cannot tell namesakes apart', async () => {
    const { host, adapter } = scriptBridge({
      helperVersion: '4.9.3',
      otherCharacters: [{ name: 'Character', avatar: 'character-avatar_1.png' }],
    });
    await expect(runPromise(adapter.readEnvironment())).resolves.toMatchObject({
      environment: { scriptExecution: null },
      coverage: { scriptExecution: false },
    });
    const capture = await runPromise(adapter.captureCharacterScripts());
    if (capture === null) throw new TypeError('Expected script capture');

    await expect(runPromise(adapter.mutateCharacterScripts({
      target: capture.target,
      expectedRawTrees: capture.rawTrees,
      removals: [],
      updates: [{ kind: 'enabled', id: scriptId, enabled: false }],
    }))).rejects.toMatchObject({
      submission: 'not-submitted',
      diagnostic: { field: 'character-scripts', reason: 'character-scripts-unsynchronized' },
    });
    expect(host.merges).toEqual([]);
    expect(host.helper.characterTrees()).toEqual([stored]);
    expect(host.server.read('character-avatar_1.png').data.extensions).toEqual({ world: '' });
  });

  it('tells namesakes apart by avatar from Helper 4.11', async () => {
    const { host, adapter } = scriptBridge({
      helperVersion: '4.11.3',
      otherCharacters: [{ name: 'Character', avatar: 'character-avatar_1.png' }],
    });
    await expect(runPromise(adapter.readEnvironment())).resolves.toMatchObject({
      environment: { scriptExecution: { characterEnabled: true } },
    });
    const capture = await runPromise(adapter.captureCharacterScripts());
    if (capture === null) throw new TypeError('Expected script capture');

    await runPromise(adapter.mutateCharacterScripts({
      target: capture.target,
      expectedRawTrees: capture.rawTrees,
      removals: [],
      updates: [{ kind: 'enabled', id: scriptId, enabled: false }],
    }));
    expect(host.server.read().data.extensions.tavern_helper).toMatchObject({
      scripts: [{ ...stored, enabled: false }],
    });
    expect(host.server.read('character-avatar_1.png').data.extensions).toEqual({ world: '' });
  });

  const namesake = { name: 'Character', avatar: 'character-avatar_1.png' };
  it.each([
    ['Helper 4.9.3 beside a namesake', '4.9.3', [namesake], false],
    ['Helper 4.9.3 without a namesake', '4.9.3', [{ name: 'Other', avatar: 'other.png' }], true],
    ['Helper 4.11.3 beside a namesake', '4.11.3', [namesake], true],
  ])('captures whether %s can tell the card apart', async (_case, helperVersion, otherCharacters, identifies) => {
    const { adapter } = scriptBridge({ helperVersion, otherCharacters });

    await expect(runPromise(adapter.captureCharacterScripts())).resolves
      .toMatchObject({ helperIdentifiesCharacter: identifies });
  });

  it('captures no card identity when Helper does not state its release', async () => {
    const { host } = scriptBridge({ otherCharacters: [namesake] });
    const source = { ...(host.window as unknown as Record<string, unknown>) };
    delete source.getTavernHelperVersion;
    const adapter = createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(source as unknown as Window));

    const capture = await runPromise(adapter.captureCharacterScripts());

    expect(capture).not.toHaveProperty('helperIdentifiesCharacter');
  });

  it('leaves the switch unknown when Helper does not state its release', async () => {
    const { host } = scriptBridge();
    const source = { ...(host.window as unknown as Record<string, unknown>) };
    delete source.getTavernHelperVersion;
    const adapter = createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(source as unknown as Window));
    await expect(runPromise(adapter.readEnvironment())).resolves.toMatchObject({
      environment: { scriptExecution: null },
      coverage: { scriptExecution: false },
    });
    expect(host.context.extensionSettings).toMatchObject({
      tavern_helper: { script: { enabled: { characters: ['character-avatar.png'] } } },
    });
  });
});

describe('Workshop character-pool generation bridge', () => {
  it('awaits generation-start listeners and forwards end and stop events', async () => {
    const host = ownerHost();
    const bridge = ownerBridge(host);
    const started: unknown[][] = [];
    let finishPreparation: () => void = () => undefined;
    const start = bridge.onGenerationStart!((type: string, dryRun: boolean, generating: boolean) => {
      started.push([type, dryRun, generating]);
      return new Promise<void>((resolve) => {
        finishPreparation = resolve;
      });
    }) as { stop(): void };
    let ended = 0;
    const end = bridge.onGenerationEnd!(() => { ended += 1; }) as { stop(): void };
    const activated: unknown[] = [];
    const activation = bridge.onWorldInfoActivated!((entries: unknown) => { activated.push(entries); }) as { stop(): void };
    const accepted = [{ world: 'Managed', uid: 1, content: 'Character lore' }];
    await host.events.emit('world_info_activated', accepted);
    expect(activated).toEqual([accepted]);

    let hostResumed = false;
    const hostWait = host.events.emit('GENERATION_AFTER_COMMANDS', 'normal', {}, false).then(() => {
      hostResumed = true;
    });
    expect(started).toEqual([['normal', false, false]]);
    await Promise.resolve();
    expect(hostResumed).toBe(false);
    finishPreparation();
    await hostWait;
    expect(hostResumed).toBe(true);
    // The host marks the body once a request passes its preflight checks.
    document.body.dataset.generating = 'true';
    void host.events.emit('GENERATION_AFTER_COMMANDS', 'swipe', {}, true);
    delete document.body.dataset.generating;
    expect(started).toEqual([['normal', false, false], ['swipe', true, true]]);

    await host.events.emit('generation_ended', 3);
    await host.events.emit('generation_stopped');
    expect(ended).toBe(2);
    start.stop();
    end.stop();
    activation.stop();
    expect(host.events.subscribed()).toEqual([]);
  });

  it('reads the generating mark from the Tavern page, not from the script frame it runs in', async () => {
    const host = ownerHost();
    host.globals.indexedDB ??= new IDBFactory();
    const frame = { ...(host.window as unknown as Record<string, unknown>),
      document: document.implementation.createHTMLDocument(), parent: host.window };
    const bridge = operations(createWorkshopTavernOwnerBridge(
      frame as unknown as Window, undefined, host.loadWorldInfoModule, { timers: clock.port },
    ));
    const seen: unknown[] = [];
    const start = bridge.onGenerationStart!((_type: string, _dryRun: boolean, generating: boolean) => { seen.push(generating); }) as { stop(): void };
    await host.events.emit('GENERATION_AFTER_COMMANDS', 'normal', {}, true);
    document.body.dataset.generating = 'true';
    try { await host.events.emit('GENERATION_AFTER_COMMANDS', 'normal', {}, true); }
    finally { delete document.body.dataset.generating; }
    expect(seen).toEqual([false, true]);
    start.stop();
  });

  it('leaves no listener behind when one of its generation events cannot be registered', () => {
    const host = ownerHost();
    const page = host.window as unknown as { eventOn: (event: string, listener: unknown) => unknown };
    const { eventOn } = page;
    page.eventOn = (event, listener) => {
      if (event === 'generation_stopped') throw new Error('Event is unavailable');
      return eventOn(event, listener);
    };
    const bridge = ownerBridge(host);
    expect(() => bridge.onGenerationEnd!(() => undefined)).toThrow('Event is unavailable');
    expect(host.events.subscribed()).toEqual([]);
  });

  it('forwards Tavern Helper request events and the ID of a Helper stop', async () => {
    const host = ownerHost();
    const bridge = ownerBridge(host);
    const ends: unknown[][] = [];
    const end = bridge.onGenerationEnd!((...args: unknown[]) => { ends.push(args); }) as { stop(): void };
    const helper: unknown[][] = [];
    const lifecycle = bridge.onHelperGeneration!((...args: unknown[]) => { helper.push(args); }) as { stop(): void };

    await host.events.emit('js_generation_requested', 'id-1', 'generateRaw', { should_silence: true });
    await host.events.emit('js_generation_started', 'id-1');
    await host.events.emit('js_generation_ended', 'reply', 'id-1', undefined);
    await host.events.emit('js_generation_started', '');
    await host.events.emit('js_generation_ended', 'reply');
    await host.events.emit('generation_stopped', 'id-2');
    await host.events.emit('generation_stopped');
    await host.events.emit('generation_ended', 3);

    expect(helper).toEqual([['requested', 'id-1'], ['started', 'id-1'], ['ended', 'id-1']]);
    expect(ends).toEqual([['id-2'], [], []]);
    expect(() => bridge.onHelperGeneration!(undefined)).toThrow(TypeError);
    end.stop();
    lifecycle.stop();
    expect(host.events.subscribed()).toEqual([]);
  });

  it('reads the current character Regex scope and owns one scan-only prompt', () => {
    const regexScripts = [{ id: 'pool', replaceString: 'template', placement: [5] }];
    const extensionPrompts: Record<string, unknown> = { other: { value: 'kept' } };
    let characterId: number | undefined = 2;
    const host = ownerHost();
    Object.assign(host.context, {
      characters: {
        2: { avatar: 'card.png', data: { extensions: { regex_scripts: regexScripts } } },
      },
      chat: [{ mes: 'greeting' }, { mes: 'reply' }],
      getCurrentChatId: () => 'card - chat',
      extensionSettings: {
        disabledExtensions: [],
        character_allowed_regex: ['card.png'],
      },
      extensionPrompts,
      // SillyTavern's setExtensionPrompt(key, value, position, depth, scan).
      setExtensionPrompt: (key: string, value: string, position: number, depth: number, scan: boolean) => {
        extensionPrompts[key] = { value, position, depth, scan };
      },
    });
    Object.defineProperty(host.context, 'characterId', { get: () => characterId });
    const bridge = ownerBridge(host);
    const read = bridge.readCharacterPoolGeneration as () => Readonly<{ regexes: unknown }> | null;
    const setScanInput = bridge.setCharacterPoolScanInput as (text: string | null) => void;

    const generation = read();
    expect(generation).toEqual({
      chatId: 'card - chat',
      lastMessageId: 1,
      regexExecutionAllowed: true,
      regexes: regexScripts,
    });
    expect(generation?.regexes).not.toBe(regexScripts);
    characterId = undefined;
    expect(read()).toBeNull();

    setScanInput('甲\n乙');
    // A scan-only prompt: position NONE, depth 0, scanned for activation.
    expect(extensionPrompts['daoyuan-workshop-character-pool-scan'])
      .toEqual({ value: '甲\n乙', position: -1, depth: 0, scan: true });
    setScanInput(null);
    expect(extensionPrompts).toEqual({ other: { value: 'kept' } });
    expect(() => setScanInput('')).toThrow(TypeError);
  });
});

describe('Workshop character-pool preparation over Tavern Helper requests', () => {
  const SCAN_PROMPT = 'daoyuan-workshop-character-pool-scan';
  const SENTINEL = Object.freeze(['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta'] as const);

  /** A card with the generated slot-0 Regex, under the real owner bridge and preparation. */
  function preparedHost() {
    const extensionPrompts: Record<string, unknown> = {};
    const host = ownerHost();
    Object.assign(host.context, {
      characterId: 2,
      characters: {
        2: {
          avatar: 'card.png',
          data: {
            extensions: {
              regex_scripts: [{
                id: 'pool',
                replaceString: workshopCharacterPoolReplaceString('5.4.2', 0),
                placement: [5],
                promptOnly: true,
                disabled: false,
              }],
            },
          },
        },
      },
      chat: [{ mes: 'greeting' }, { mes: 'reply' }],
      getCurrentChatId: () => 'card - chat',
      extensionSettings: { disabledExtensions: [], character_allowed_regex: ['card.png'] },
      extensionPrompts,
      setExtensionPrompt: (key: string, value: string, position: number, depth: number, scan: boolean) => {
        extensionPrompts[key] = { value, position, depth, scan };
      },
    });
    const report = vi.fn();
    const preparation = connectCharacterPoolPreparation(
      ownerBridge(host),
      () => fromAsync(async () => SENTINEL),
      (names, slots) => slots.map((slot) => names[slot]!),
      report,
      () => [],
    );
    if (preparation === null) throw new TypeError('Expected a preparation');
    // A caller asking for a different turn of the same chat and core version.
    const laterTurn = { coreVersion: '5.4.2', chatId: 'card - chat', turn: 7 };
    return {
      host,
      preparation,
      report,
      prompt: () => (extensionPrompts[SCAN_PROMPT] as { value: string } | undefined)?.value,
      retained: () => preparation.retained(laterTurn)?.[0],
    };
  }

  /** Helper 4.12's generateRaw up to its request: requested, awaited start, response start. */
  async function helperRequest(host: OwnerHost, generationId: string, shouldSilence: boolean): Promise<void> {
    await host.events.emit('js_generation_requested', generationId, 'generateRaw', { should_silence: shouldSilence });
    await host.events.emit('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
    await host.events.emit('js_generation_started', generationId);
  }

  async function helperSuccess(host: OwnerHost, generationId: string): Promise<void> {
    await host.events.emit('js_generation_before_end', { message: 'reply' }, generationId);
    await host.events.emit('js_generation_ended', 'reply', generationId, undefined);
  }

  it('ends a successful silent request, which emits no native end', async () => {
    const { host, preparation, report, prompt, retained } = preparedHost();
    await helperRequest(host, 'silent', true);
    expect(prompt()).toBe('Alpha');
    expect(retained()).toBe('Alpha');

    await helperSuccess(host, 'silent');

    expect(prompt()).toBeUndefined();
    expect(retained()).toBeUndefined();
    preparation.stop();
    expect(host.events.subscribed()).toEqual([]);
    expect(report).not.toHaveBeenCalled();
  });

  it('still ends a native generation on its native end', async () => {
    const { host, prompt, retained } = preparedHost();
    await host.events.emit('GENERATION_AFTER_COMMANDS', 'normal', { automatic_trigger: false }, false);
    expect(retained()).toBe('Alpha');

    await host.events.emit('generation_ended', 3);

    expect(prompt()).toBeUndefined();
    expect(retained()).toBeUndefined();
  });

  it('ends a visible request once, whichever of its two ends arrives', async () => {
    const { host, prompt, retained } = preparedHost();
    await helperRequest(host, 'visible', false);
    await helperSuccess(host, 'visible');
    expect(retained()).toBeUndefined();
    // Helper's finally block then hides the stop button, which ends natively.
    await host.events.emit('generation_ended', 3);
    expect(prompt()).toBeUndefined();

    await helperRequest(host, 'next', true);
    await helperSuccess(host, 'visible');
    expect(prompt()).toBe('Alpha');
    expect(retained()).toBe('Alpha');
  });

  it('keeps a newer preparation when an overlapping older request ends or stops', async () => {
    const { host, prompt, retained } = preparedHost();
    await helperRequest(host, 'first', true);
    await helperRequest(host, 'second', true);
    await host.events.emit('GENERATION_AFTER_COMMANDS', 'normal', { automatic_trigger: false }, false);

    await helperSuccess(host, 'first');
    // Helper's stopGenerationById names the request it stops.
    await host.events.emit('generation_stopped', 'second');

    expect(prompt()).toBe('Alpha');
    expect(retained()).toBe('Alpha');
    await host.events.emit('generation_stopped');
    expect(prompt()).toBeUndefined();
    expect(retained()).toBeUndefined();
  });

  it('ends a stopped silent request whose response then fails without an end', async () => {
    const { host, prompt, retained } = preparedHost();
    await host.events.emit('js_generation_requested', 'stopped', 'generateRaw', { should_silence: true });
    await host.events.emit('generation_stopped', 'stopped');
    // The aborted request still finishes assembling before its response fails.
    await host.events.emit('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
    expect(retained()).toBe('Alpha');

    await host.events.emit('js_generation_started', 'stopped');

    expect(prompt()).toBeUndefined();
    expect(retained()).toBeUndefined();
  });
});

describe('Workshop Tavern owner bridge host lookup', () => {
  it('looks each Helper function up when its bridge operation runs', async () => {
    const host = ownerHost();
    host.page.characterId = 'first.png';
    host.page.characterName = 'First';
    const bridge = ownerBridge(host);
    Object.assign(host.globals, {
      getCurrentCharacterId: () => 'second.png',
      getCurrentCharacterName: () => 'Second',
    });

    expect(bridge.getCurrentCharacterId!()).toBe('second.png');
    expect(bridge.getCurrentCharacterName!()).toBe('Second');
  });

  it.each([
    ['setCurrentCharLorebooks', 'not-submitted', 0],
    ['saveSettingsDebounced', 'unknown', 1],
  ] as const)('reports the binding submission outcome when %s disappears during the precheck', async (capability, submission, writes) => {
    const host = bindingsHost();
    const adapter = legacyOwnerAdapter(ownerBridge(host));
    host.hooks.respond = () => {
      delete (capability === 'setCurrentCharLorebooks' ? host.globals : host.context)[capability];
      return undefined;
    };
    await expect(runPromise(adapter.rebindCurrentCharacter('character.png', currentBindings, targetBindings))).rejects.toMatchObject({
      submission, diagnostic: { reason: 'host-capability-unavailable' },
    });
    expect(host.writesOf('setCurrentCharLorebooks')).toHaveLength(writes);
  });
});
