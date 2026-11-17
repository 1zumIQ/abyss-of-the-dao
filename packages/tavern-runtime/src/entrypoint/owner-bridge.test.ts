import { runInNewContext } from 'node:vm';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { HOST_READ_TIMEOUT_MS, HOST_WRITE_TIMEOUT_MS } from '../host-operations/errors';
import { readHostFailureEvidence } from '../host-operations/report';
import { createApplyWriter } from '../controller/apply-writer';
import { diagnoseTavernHostFailure } from '../shared/diagnostics';
import { createSillyTavernWorkshopAdapter, WorkshopTavernMutationConflictError } from '../adapters';
import { WorkshopBootstrapError } from './bootstrap-error';
import { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { persistedWorldbookEntry, projectedWorldbookEntry } from './__fixtures__/worldbook-entry';
import { createTavernHelperHostFixture } from './__fixtures__/tavern-helper-host';
import {
  createOwnerHost, jsonResponse, SETTINGS_SAVE_DELAY_MS, type HostResponse, type OwnerHost,
} from './__fixtures__/owner-host';

type Operation = (...args: unknown[]) => unknown;
type Operations = Readonly<Record<string, Operation>>;

function operations(value: unknown): Operations {
  return value as Operations;
}

/** The owner bridge over `host`, with its operations callable. */
function ownerBridge(host: OwnerHost): Operations {
  return operations(createWorkshopTavernOwnerBridge(host.window));
}

/** The bridge's own writers, or the apply submission writers it publishes. */
function writersOf(host: OwnerHost, path: string): Operations {
  const bridge = ownerBridge(host);
  return path === 'apply' ? operations(bridge.applyWorldbookWrites) : bridge;
}

const MUTATION_CONFLICT = { code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT' };
const NOT_SUBMITTED = { code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED' };

/** A host page with additional bindings that SillyTavern has already saved. */
const currentBindings = { primary: 'Primary', additional: ['Existing'] };
const targetBindings = { primary: 'Primary', additional: ['Existing', 'Managed'] };

function bindingsHost(): OwnerHost {
  const host = createOwnerHost();
  host.page.bindings = currentBindings;
  host.setPersistedAdditional(currentBindings.additional);
  return host;
}

function rebind(writers: Operations, target: unknown = targetBindings): Promise<unknown> {
  return Promise.resolve(writers.rebindWorkshopCharacterWorldbooks!('character.png', currentBindings, target));
}

/** A host page holding Worldbook `name` both in persistence and in Helper's list. */
function worldbookHost(name: string, book: unknown, options?: Parameters<typeof createOwnerHost>[0]): OwnerHost {
  const host = createOwnerHost(options);
  host.server.worldbooks.set(name, book);
  host.page.listedWorldbooks = [name];
  return host;
}

/** Models a still-live bridge published before apply submission support. */
function legacyOwnerAdapter(bridge: Readonly<Record<string, unknown>>) {
  const legacy = { ...bridge };
  delete legacy.applyWorldbookWrites;
  return createSillyTavernWorkshopAdapter(legacy);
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
    createOrReplaceWorldbook: () => undefined,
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

function setCharacterEditorJsonData(value: string): void {
  const field = document.createElement('input');
  field.id = 'character_json_data';
  field.value = value;
  document.body.replaceChildren(field);
}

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

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('Workshop apply Worldbook submissions', () => {
  it.each(['managed', 'primary'])('bounds the %s commit event wait without persistence reads', async (kind) => {
    vi.useFakeTimers();
    const host = createOwnerHost({ nativeWorldbooks: true });
    // Neither writer's save is ever announced.
    host.hooks.writeWorldbook = () => true;
    host.hooks.saveWorldbook = () => undefined;
    const writers = writersOf(host, 'apply');
    const raw = { entries: { target: { uid: 7, disable: false } } };
    const outcome = Promise.resolve(kind === 'managed'
      ? writers.createOrReplaceWorldbook!('Managed', [], { render: 'debounced' }, null)
      : writers.setWorkshopWorldbookEntriesEnabled!('Primary', [{ uid: 7, expectedEnabled: true, enabled: false }], requireCanonicalJson(raw)))
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(0);
    expect(host.events.listening('worldinfo_updated')).toBe(1);

    await vi.advanceTimersByTimeAsync(HOST_WRITE_TIMEOUT_MS);
    expect(await outcome).toMatchObject({ reason: 'host-operation-timeout', timeoutMs: HOST_WRITE_TIMEOUT_MS });
    expect(host.requests).toEqual([]);
    expect(host.events.listening('worldinfo_updated')).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['invalid JSON', '{', 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED'],
    ['invalid book shape', '[]', 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT'],
    ['missing UID', requireCanonicalJson({ entries: {} }), 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT'],
    ['duplicate UID', requireCanonicalJson({ entries: { a: { uid: 7 }, b: { uid: 7 } } }), 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT'],
    ['stale switch', requireCanonicalJson({ entries: { a: { uid: 7, disable: true } } }), 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT'],
  ])('rejects primary preflight raw with %s before submission', async (_label, raw, code) => {
    const host = createOwnerHost({ nativeWorldbooks: true });
    const writers = writersOf(host, 'apply');

    await expect(writers.setWorkshopWorldbookEntriesEnabled!(
      'Primary', [{ uid: 7, expectedEnabled: true, enabled: false }], raw,
    )).rejects.toMatchObject({ code });
    expect(host.writes).toEqual([]);
    expect(host.requests).toEqual([]);
  });

  it('reports a managed writer removed before submission without issuing reads', async () => {
    const host = createOwnerHost();
    const writers = writersOf(host, 'apply');
    delete host.globals.createOrReplaceWorldbook;

    await expect(writers.createOrReplaceWorldbook!('Managed', [], {}, null)).rejects.toMatchObject(NOT_SUBMITTED);
    expect(host.requests).toEqual([]);
  });
});

describe('Workshop Tavern lifecycle bridge', () => {
  it('forwards saved Worldbook events and unsubscribes on teardown', () => {
    const host = createOwnerHost();
    const changed: string[] = [];
    const subscription = ownerBridge(host).onWorldbookChanged!((name: string) => changed.push(name)) as { stop(): void };

    host.events.emit('worldinfo_updated', 'Primary', { entries: {} });
    expect(changed).toEqual(['Primary']);
    subscription.stop();
    subscription.stop();
    host.events.emit('worldinfo_updated', 'Primary', { entries: {} });
    expect(changed).toEqual(['Primary']);
    expect(host.events.listening('worldinfo_updated')).toBe(0);
  });

  it('subscribes to chat changes until the first stop', () => {
    const host = createOwnerHost();
    let changes = 0;
    const subscription = ownerBridge(host).onChatChanged!(() => { changes += 1; }) as { stop(): void };

    host.events.emit('chat_id_changed');
    subscription.stop();
    subscription.stop();
    host.events.emit('chat_id_changed');
    expect(changes).toBe(1);
    expect(host.events.subscribed()).toEqual([]);
  });

  it('exposes no raw host writers', () => {
    const bridge = ownerBridge(createOwnerHost());

    expect(bridge).not.toHaveProperty('eventOn');
    expect(bridge).not.toHaveProperty('setCurrentCharLorebooks');
    expect(bridge).not.toHaveProperty('saveSettings');
  });

  it('attributes a missing browser structuredClone instead of host data', () => {
    const host = createOwnerHost();
    host.context.extensionSettings = { regex: [{ id: 'global' }] };
    const bridge = ownerBridge(host);
    const originalStructuredClone = globalThis.structuredClone;
    try {
      Object.defineProperty(globalThis, 'structuredClone', {
        value: undefined,
        configurable: true,
      });
      expect(() => bridge.getWorkshopGlobalRegexes!())
        .toThrow('structuredClone is unavailable in this browser');
    } finally {
      Object.defineProperty(globalThis, 'structuredClone', {
        value: originalStructuredClone,
        configurable: true,
      });
    }
  });

  it('accepts the SillyTavern 1.17 host surface', () => {
    expect(() => ownerBridge(createOwnerHost())).not.toThrow();
  });

  it.each([
    ['window', 'createOrReplaceWorldbook'],
    ['context', 'getOneCharacter'],
    ['context', 'selectCharacterById'],
    ['context', 'reloadCurrentChat'],
    ['context', 'saveSettingsDebounced'],
  ] as const)('classifies a missing %s %s by name instead of as an unknown error', (owner, capability) => {
    const host = createOwnerHost();
    delete (owner === 'window' ? host.globals : host.context)[capability];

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

  it('reports an unsaved rebind at the read deadline as a readback mismatch', async () => {
    vi.useFakeTimers();
    const host = bindingsHost();
    host.hooks.settingsSave = 'drop';

    const outcome = rebind(ownerBridge(host)).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(HOST_READ_TIMEOUT_MS);
    const unsaved = await outcome;
    expect(unsaved).toMatchObject({ message: 'SillyTavern settings persistence was not confirmed' });
    // A decodable readback that lacks the target is not a settings structure error.
    expect(diagnoseTavernHostFailure(unsaved)).toEqual({ reason: 'readback-mismatch' });
  });

  it.each([
    ['without a world_info record', JSON.stringify({ world_info_settings: {} }), 'settings-response-invalid'],
    ['that is not JSON', '{', 'settings-json-invalid'],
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
    }],
    ['locally changed bindings', (host: OwnerHost) => {
      host.page.bindings = { primary: 'Locally changed', additional: ['Existing'] };
    }],
    ['another current character', (host: OwnerHost) => {
      host.page.characterId = 'other.png';
    }],
  ])('rejects %s as a conflict without submitting', async (_label, change) => {
    const host = bindingsHost();
    change(host);

    await expect(rebind(ownerBridge(host))).rejects.toMatchObject(MUTATION_CONFLICT);
    expect(host.writes).toEqual([]);
  });

  it.each(['legacy', 'apply'].flatMap(path => ['deferred', 'stale-save'].map(save => ({ path, save }))))(
    'confirms $path bindings after $save settings saves without releasing early', async ({ path, save }) => {
      vi.useFakeTimers();
      const host = bindingsHost();
      // The debounced save runs later; so does native saveSettings while settings
      // load or a response-length override is active.
      host.hooks.settingsSave = save === 'stale-save' ? 'stale-then-deferred' : 'deferred';
      let settled = false;
      const outcome = rebind(writersOf(host, path)).finally(() => { settled = true; });

      await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DELAY_MS / 2);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DELAY_MS / 2);
      await expect(outcome).resolves.toBeUndefined();
      // Legacy writers read once before submitting; each announced save is read back.
      expect(host.requestPaths()).toEqual(Array.from(
        { length: (path === 'legacy' ? 1 : 0) + (save === 'stale-save' ? 2 : 1) },
        () => '/api/settings/get',
      ));
      expect(host.events.listening('settings_updated')).toBe(0);
    },
  );

  it.each(['legacy', 'apply'])('stops confirming %s bindings at the deadline although saves keep arriving', async (path) => {
    vi.useFakeTimers();
    // Saves keep landing without the bindings, as when another writer replaces
    // them, and every settings read outlasts the next save.
    const host = bindingsHost();
    host.hooks.settingsSave = 'drop';
    host.hooks.respond = (request) => new Promise<HostResponse>((resolve) => {
      setTimeout(() => resolve(jsonResponse(host.persisted(request))), 2_000);
    });
    const saves = setInterval(() => host.events.emit('settings_updated'), 1_000);
    try {
      let settled = false;
      const outcome = rebind(writersOf(host, path)).catch((error: unknown) => error).finally(() => { settled = true; });

      await vi.advanceTimersByTimeAsync(HOST_READ_TIMEOUT_MS + 10_000);
      expect(settled).toBe(true);
      expect(diagnoseTavernHostFailure(await outcome)).toEqual({ reason: 'readback-mismatch' });
      expect(host.events.listening('settings_updated')).toBe(0);
    } finally {
      clearInterval(saves);
    }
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
    const host = createOwnerHost();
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

  it.each(['context', 'native-module'] as const)(
    'writes partial managed Regex updates using %s refresh with same-name IDs after capturing a different editor chat', async (refreshSource) => {
    // Items a write cannot address stay in place, exactly as stored.
    const originalRegexes: unknown[] = [{
      id: 'existing',
      scriptName: 'Managed',
      hostOnly: { preserve: true },
    }, { scriptName: 'Third-party without an ID' }, 'not a Regex'];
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
          // SillyTavern's Regex panel assigns an ID in memory only; it must never be saved.
          data: { extensions: { regex_scripts: [
            originalRegexes[0],
            { scriptName: 'Third-party without an ID', id: 'assigned-in-memory' },
            originalRegexes[2],
          ] } },
          json_data: JSON.stringify({
            chat: 'current-chat',
            data: { extensions: { regex_scripts: originalRegexes } },
          }),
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
    const selectCharacterById = async (
      characterId: number,
      options: Readonly<{ switchMenu: boolean }>,
    ) => {
      expect(persistenceEvents).toEqual(['merge', 'readback', 'refresh']);
      expect(characterId).toBe(2);
      expect(options).toEqual({ switchMenu: false });
      persistenceEvents.push('select');
      const character = (context.characters as Record<number, {
        json_data: string;
      }>)[characterId]!;
      setCharacterEditorJsonData(character.json_data);
    };
    const reloadCurrentChat = async () => {
      expect(persistenceEvents).toEqual([
        'merge',
        'readback',
        'refresh',
        'select',
      ]);
      persistenceEvents.push('reload');
      persistencePending = false;
    };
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
    setCharacterEditorJsonData(JSON.stringify({
      chat: 'previous-chat',
      data: { extensions: { regex_scripts: originalRegexes } },
    }));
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
    expect(persistenceEvents).toEqual([
      'merge',
      'readback',
      'refresh',
      'select',
      'reload',
    ]);
    const afterAddition = await (
      bridge.captureWorkshopCharacterRegexes as () => Promise<{
        target: { sessionIndex: number; avatar: string };
        rawRegexes: unknown[];
      }>
    )();
    expect(afterAddition).toMatchObject({ rawRegexes: [
      ...originalRegexes,
      { id: 'new-managed', scriptName: 'Managed', disabled: false },
    ] });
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
    expect(persistedRegexes).toEqual([
      { id: 'new-managed', scriptName: 'Managed', disabled: false },
      originalRegexes[1],
      originalRegexes[2],
      originalRegexes[0],
    ]);
    expect(persistenceEvents).toEqual(['merge', 'readback', 'refresh', 'select', 'reload']);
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
    )('current')).rejects.toThrow('bindings are not synchronized');
  });

  it.each([
    ['session index', (context: Record<string, unknown>) => {
      context.characterId = 2;
    }],
    ['avatar', (context: Record<string, unknown>) => {
      const characters = context.characters as Record<number, Record<string, unknown>>;
      characters[1]!.avatar = 'replacement.png';
    }],
    ['raw Regex state', (context: Record<string, unknown>) => {
      const characters = context.characters as Record<number, {
        data: { extensions: { regex_scripts: unknown[] } };
      }>;
      characters[1]!.data.extensions.regex_scripts.push({
        id: 'local-change',
        scriptName: 'Local change',
      });
    }],
  ] as const)(
    'rejects changed captured character %s before persistence',
    async (_caseName, change) => {
      const originalRegexes = [{ id: 'managed', scriptName: 'Managed' }];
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
      change(context);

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
    // submission, then the character refresh, editor selection and chat reload.
    ['request headers rejection', 'headers' as const, 'persistence was not confirmed', []],
    ['pre-write read rejection', 'before-write' as const, 'persistence was not confirmed', []],
    ['merge rejection', 'merge' as const, 'persistence was not confirmed', ['merge']],
    ['readback rejection', 'readback' as const, 'persistence was not confirmed', ['merge']],
    ['readback mismatch', 'readback-mismatch' as const, 'persistence was not confirmed', ['merge']],
    ['invalid readback response', 'invalid-readback' as const, 'persistence was not confirmed', ['merge']],
    ['malformed readback JSON', 'malformed-readback' as const, 'response JSON is invalid', ['merge']],
    ['character refresh rejection', 'refresh' as const, 'Character refresh failed', ['merge', 'refresh']],
    ['current character changed during refresh', 'identity' as const, 'Regex state was not synchronized', ['merge', 'refresh']],
    ['editor refresh rejection', 'selection' as const, 'Character selection failed', ['merge', 'refresh', 'select']],
    ['reload rejection', 'reload' as const, 'Chat reload failed', ['merge', 'refresh', 'select', 'reload']],
    ['current memory desynchronization', 'memory' as const, 'Regex state was not synchronized', ['merge', 'refresh']],
    ['editor JSON desynchronization', 'json-data' as const, 'editor state was not synchronized', ['merge', 'refresh', 'select', 'reload']],
    ['editor desynchronization', 'editor' as const, 'editor state was not synchronized', ['merge', 'refresh', 'select', 'reload']],
  ])('fails closed for character persistence %s', async (
    _caseName,
    failure,
    expectedError,
    expectedSteps,
  ) => {
    const hostSteps: string[] = [];
    const rawRegexes = [{ id: 'managed', scriptName: 'Managed' }];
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
    setCharacterEditorJsonData(JSON.stringify({ data }));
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
      if (failure === 'refresh') throw new Error('Character refresh failed');
      if (failure !== 'memory') {
        const nextData = {
          extensions: { regex_scripts: structuredClone(persistedRegexes) },
        };
        (context.characters as Record<number, unknown>)[1] = {
          avatar: 'target.png',
          data: nextData,
          json_data: failure === 'json-data'
            ? JSON.stringify({ data })
            : JSON.stringify({ data: nextData }),
        };
      }
      if (failure === 'identity') context.characterId = 2;
    };
    context.selectCharacterById = async (
      characterId: number,
      options: Readonly<{ switchMenu: boolean }>,
    ) => {
      hostSteps.push('select');
      expect(characterId).toBe(1);
      expect(options).toEqual({ switchMenu: false });
      if (failure === 'selection') {
        throw new Error('Character selection failed');
      }
      if (failure === 'identity') context.characterId = characterId;
      if (failure !== 'editor') {
        const selected = (context.characters as Record<number, {
          json_data: string;
        }>)[characterId]!;
        setCharacterEditorJsonData(selected.json_data);
      }
    };
    context.reloadCurrentChat = async () => {
      hostSteps.push('reload');
      if (failure === 'reload') throw new Error('Chat reload failed');
    };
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
    await expect(mutationResult).rejects.toThrow(expectedError);
    if (failure === 'identity' || failure === 'memory') {
      await expect(mutationResult).rejects.toMatchObject({ reason: 'character-response-invalid' });
    }
    if (failure === 'malformed-readback') {
      // The parser's message can quote the saved card, so it is not kept as the cause.
      const error: unknown = await mutationResult.catch((cause: unknown) => cause);
      expect(error).toMatchObject({ reason: 'host-json-invalid' });
      expect((error as Error).cause).toBeUndefined();
    }
    if (failure === 'before-write' || failure === 'headers') {
      await expect(mutationResult).rejects.toMatchObject({
        code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED',
        owner: 'daoyuan-workshop-tavern-owner',
      });
    } else {
      await expect(mutationResult).rejects.not.toMatchObject({
        code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED',
      });
    }
    expect(hostSteps).toEqual(expectedSteps);
    if (failure === 'identity') {
      expect(context.characterId).toBe(2);
    }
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
    setCharacterEditorJsonData(JSON.stringify({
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
    expect(hostSteps).toEqual(['refresh', 'select', 'reload']);
    expect(bridge).not.toHaveProperty('replaceTavernRegexes');
  });

  it('projects Worldbook entries from persisted settings when the list route is absent', async () => {
    const host = createOwnerHost();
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
    const host = createOwnerHost();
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
    const host = createOwnerHost();
    host.server.worldbooks.set('Managed', target);
    host.hooks.writeWorldbook = (name) => {
      host.server.worldNames = ['Managed'];
      host.server.worldbooks.set('Managed', target);
      host.events.emit('worldinfo_updated', name, target);
      return undefined;
    };
    if (foreign) host.hooks.respond = (request) => jsonResponse(runInNewContext(`(${JSON.stringify(host.persisted(request))})`));
    const adapter = legacyOwnerAdapter(ownerBridge(host));
    const { entries } = await adapter.readWorldbook('Managed');
    host.server.worldbooks.set('Managed', before);
    const expected = exists ? await adapter.readWorldbook('Managed') : null;
    if (!exists) host.server.worldNames = [];
    // A change after preflight must still be seen by the owner's one read.
    if (race === 'content') host.server.worldbooks.set('Managed', { ...before, entries: { 1: persistedWorldbookEntry({ content: 'changed' }) } });
    if (race === 'unknown-field') host.server.worldbooks.set('Managed', { ...before, hostOnly: { keep: false } });
    if (race === 'duplicate') host.server.worldNames = ['Managed', 'Managed'];
    if (race === 'absent') host.server.worldNames = [];
    host.requests.length = 0;

    const outcome = adapter.replaceWorldbook('Managed', expected, entries);
    if (written) await expect(outcome).resolves.toBeUndefined();
    else if (race === 'duplicate') await expect(outcome).rejects.toMatchObject({ submission: 'not-submitted' });
    else await expect(outcome).rejects.toThrow(WorkshopTavernMutationConflictError);
    expect(host.writesOf('createOrReplaceWorldbook')).toHaveLength(written ? 1 : 0);
    // Index and content are each read once before the write; durable
    // confirmation then rereads only the saved content.
    const paths = host.requestPaths();
    expect(paths.filter((pathname) => pathname === '/api/settings/get')).toHaveLength(reads.settings);
    expect(paths.filter((pathname) => pathname === '/api/worldinfo/get')).toHaveLength(reads.worldbook);
    if (written) expect(paths.at(-1)).toBe('/api/worldinfo/get');
  });

  it('bounds the one pre-write read and reports its expiry as not submitted', async () => {
    vi.useFakeTimers();
    const host = createOwnerHost();
    host.hooks.respond = () => new Promise<never>(() => undefined);
    const outcome = legacyOwnerAdapter(ownerBridge(host)).replaceWorldbook('Managed', null, []).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(HOST_READ_TIMEOUT_MS);

    expect(await outcome).toMatchObject({
      submission: 'not-submitted',
      diagnostic: { stage: 'apply-write', field: 'worldbook-entry', reason: 'host-operation-timeout' },
      cause: { cause: { hostOperation: 'readWorkshopWorldbookSnapshot', worldbookName: 'Managed', timeoutMs: HOST_READ_TIMEOUT_MS } },
    });
    expect(host.writes).toEqual([]);
  });

  it('cancels an expired pre-write read so a late index starts no Worldbook request', async () => {
    vi.useFakeTimers();
    const host = createOwnerHost();
    host.server.worldNames = ['Managed'];
    let answerSettings!: () => void;
    // The index arrives only after the caller's deadline, unless the read was cancelled.
    host.hooks.respond = (request) => (request.pathname !== '/api/settings/get'
      ? new Promise<never>(() => undefined)
      : new Promise<HostResponse>((resolve, reject) => {
        request.signal?.addEventListener('abort', () => reject(request.signal!.reason), { once: true });
        answerSettings = () => resolve(jsonResponse(host.persisted(request)));
      }));
    const outcome = legacyOwnerAdapter(ownerBridge(host)).replaceWorldbook('Managed', null, []).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(HOST_READ_TIMEOUT_MS);
    expect(await outcome).toMatchObject({ submission: 'not-submitted' });
    expect(host.requests).toEqual([
      { pathname: '/api/settings/get', body: {}, signal: expect.objectContaining({ aborted: true }) },
    ]);

    answerSettings();
    await vi.advanceTimersByTimeAsync(HOST_READ_TIMEOUT_MS);
    expect(host.requestPaths()).toEqual(['/api/settings/get']);
    expect(host.writes).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fails an unconfirmed Worldbook save at the write deadline and stops observing it', async () => {
    vi.useFakeTimers();
    const host = createOwnerHost();
    // SillyTavern never announces the save, so its outcome stays unknown.
    host.hooks.writeWorldbook = () => true;
    const outcome = legacyOwnerAdapter(ownerBridge(host)).replaceWorldbook('Managed', null, []).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(0);
    expect(host.events.listening('worldinfo_updated')).toBe(1);

    await vi.advanceTimersByTimeAsync(HOST_WRITE_TIMEOUT_MS);
    expect(await outcome).toMatchObject({
      submission: 'unknown',
      cause: { reason: 'host-operation-timeout', timeoutMs: HOST_WRITE_TIMEOUT_MS },
    });
    expect(host.events.listening('worldinfo_updated')).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['replace', 'enabled'].flatMap(mutation => ['http', 'network', 'json'].map(failure => ({ mutation, failure }))))(
    'preserves $failure failures before the owner submits a Worldbook $mutation', async ({ mutation, failure }) => {
      const original = new Error(`Original ${failure} failure`);
      const host = createOwnerHost({ nativeWorldbooks: true });
      // The owner's single pre-write read fails, before its actual write starts.
      host.hooks.respond = () => {
        if (failure === 'network') return Promise.reject(original);
        return failure === 'http'
          ? { ok: false, status: 503 }
          : { ok: true, json: async () => { throw original; } };
      };
      const adapter = legacyOwnerAdapter(ownerBridge(host));
      const error: unknown = await (mutation === 'replace'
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
    })).rejects.toThrow('Regex mutation is incompatible');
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
    })).rejects.toThrow('Regex mutation is incompatible');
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
    })).rejects.toThrow('Regex mutation is incompatible');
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

    characterId = 2;
    await expect(mutate(replacement)).rejects.toThrow(
      'Regex mutation is incompatible',
    );
    characterId = 1;
    firstRegexes[0]!.disabled = true;
    await expect(mutate(replacement)).rejects.toThrow(
      'Regex mutation is incompatible',
    );
    firstRegexes.splice(
      0,
      firstRegexes.length,
      structuredClone(original),
      { id: 'managed', scriptName: 'Other name' },
    );
    await expect(mutate({
      ...replacement,
      ...capturePrecondition(),
    })).rejects.toThrow(
      'Regex mutation is incompatible',
    );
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
    })).rejects.toThrow('Regex mutation is incompatible');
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
    })).rejects.toThrow('Regex mutation is incompatible');
    expect(hostCalls).toEqual([]);
  });

  it.each([true, false])('writes a first Regex when the collection is absent (json_data=%s)', async (withJsonData) => {
    // The host steps this write takes: never a legacy writer, one refresh after the merge.
    const hostSteps: string[] = [];
    const writeExtensionField = async () => { hostSteps.push('legacy write'); };
    let persistedRegexes: unknown[] = [];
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
          data: {
            extensions: {
              regex_scripts: persistedRegexes,
            },
          },
        }),
      };
    };
    const context: Record<string, unknown> = {
      characterId: 3,
      characters: {
        3: {
          avatar: 'character.png',
          data: { extensions: {} },
          ...(withJsonData ? { json_data: JSON.stringify({ data: { extensions: {} } }) } : {}),
        },
      },
      extensionSettings: {
        disabledExtensions: [],
        character_allowed_regex: ['character.png'],
      },
      getRequestHeaders: () => ({}),
      writeExtensionField,
    };
    setCharacterEditorJsonData(JSON.stringify({
      data: { extensions: {} },
    }));
    const getOneCharacter = async (avatar: string) => {
      hostSteps.push('refresh');
      expect(avatar).toBe('character.png');
      const data = {
        extensions: { regex_scripts: structuredClone(persistedRegexes) },
      };
      (context.characters as Record<number, unknown>)[3] = {
        avatar: 'character.png',
        data,
        ...(withJsonData ? { json_data: JSON.stringify({ data }) } : {}),
      };
    };
    const selectCharacterById = async (
      characterId: number,
      options: Readonly<{ switchMenu: boolean }>,
    ) => {
      hostSteps.push('select');
      expect(characterId).toBe(3);
      expect(options).toEqual({ switchMenu: false });
      if (withJsonData) {
        const selected = (context.characters as Record<number, { json_data: string }>)[characterId]!;
        setCharacterEditorJsonData(selected.json_data);
      }
    };
    const reloadCurrentChat = async () => { hostSteps.push('reload'); };
    context.getOneCharacter = getOneCharacter;
    context.selectCharacterById = selectCharacterById;
    context.reloadCurrentChat = reloadCurrentChat;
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
    expect(capture.rawRegexes).toEqual([]);
    await expect((bridge.mutateWorkshopCharacterRegexes as (
      input: unknown,
    ) => Promise<void>)({
      target: capture.target,
      expectedRawRegexes: capture.rawRegexes,
      removals: [],
      updates: [{
        id: 'first-install',
        scriptName: 'First install',
        expectedScriptName: null,
        expected: null,
        mode: 'replace',
        fields: { disabled: false },
      }],
      managedOrderIds: ['first-install'],
    })).resolves.toBeUndefined();
    expect(persistedRegexes).toEqual([{
      id: 'first-install',
      scriptName: 'First install',
      disabled: false,
    }]);
    expect(hostSteps).toEqual(['refresh', 'select', 'reload']);
    await expect((
      bridge.captureWorkshopCharacterRegexes as () => Promise<{
        rawRegexes: unknown[];
      }>
    )()).resolves.toMatchObject({ rawRegexes: persistedRegexes });
  });

  it('classifies character record admission failures for support diagnostics', async () => {
    const requests: string[] = [];
    const fetch = async (pathname: string) => {
      requests.push(pathname);
      return { ok: true };
    };
    const context: Record<string, unknown> = {
      characterId: 3,
      characters: {
        3: { avatar: 'character.png' },
      },
      getRequestHeaders: () => ({}),
    };
    const source = ownerSource({
      fetch,
      SillyTavern: {
        getContext: () => context,
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );

    const failure: unknown = await ((
      bridge.mutateWorkshopCharacterRegexes as (
        input: unknown,
      ) => Promise<void>
    )({
      target: { sessionIndex: 3, avatar: 'character.png' },
      expectedRawRegexes: [],
      removals: [],
      updates: [],
      managedOrderIds: [],
    })).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(diagnoseTavernHostFailure(failure)).toEqual({
      reason: 'character-response-invalid',
    });
    expect(requests).toEqual([]);
  });

  it('classifies missing character refresh capabilities before writing', async () => {
    const requests: string[] = [];
    const fetch = async (pathname: string) => {
      requests.push(pathname);
      return {
        ok: true,
        json: async () => ({ data: { extensions: { regex_scripts: [] } } }),
      };
    };
    const context: Record<string, unknown> = {
      characterId: 3,
      characters: {
        3: {
          avatar: 'character.png',
          data: { extensions: {} },
        },
      },
      getRequestHeaders: () => ({}),
      selectCharacterById: async () => undefined,
      reloadCurrentChat: async () => undefined,
    };
    const source = ownerSource({
      fetch,
      SillyTavern: {
        getContext: () => context,
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );
    context.selectCharacterById = undefined;
    context.reloadCurrentChat = undefined;

    const failure: unknown = await ((
      bridge.mutateWorkshopCharacterRegexes as (
        input: unknown,
      ) => Promise<void>
    )({
      target: { sessionIndex: 3, avatar: 'character.png' },
      expectedRawRegexes: [],
      removals: [],
      updates: [],
      managedOrderIds: [],
    })).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(diagnoseTavernHostFailure(failure)).toEqual({
      reason: 'host-capability-unavailable',
    });
    // The capture reads the card once; nothing is merged.
    expect(requests).toEqual(['/api/characters/get']);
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
      ['saveWorldInfo', 'Primary'],
      ['reloadWorldInfoEditor', 'Primary'],
    ]);
    // The precheck proves the index entry once; the durable readback rereads content.
    expect(host.requestPaths()).toEqual(path === 'legacy' ? [
      '/api/settings/get',
      '/api/worldinfo/get',
      '/api/worldinfo/get',
    ] : []);
    expect(host.events.subscribed()).toEqual([]);
  });

  it.each([
    ['a duplicate UID', { entries: { one: { uid: 4, disable: false }, duplicate: { uid: 4, disable: true } } }, true],
    ['a stale enabled state', { entries: { one: { uid: 4, disable: false } } }, false],
    ['an absent book', null, true],
  ])('rejects %s before saving', async (_label, book, expectedEnabled) => {
    const host = createOwnerHost({ nativeWorldbooks: true });
    if (book !== null) host.server.worldbooks.set('Primary', book);

    await expect(ownerBridge(host).setWorkshopWorldbookEntriesEnabled!('Primary', [{
      uid: 4,
      expectedEnabled,
      enabled: false,
    }])).rejects.toMatchObject(MUTATION_CONFLICT);
    expect(host.writes).toEqual([]);
  });

  /** Starts a managed write and resolves once Helper has received it. */
  async function submittedWrite(host: OwnerHost, write: () => unknown) {
    let settled = false;
    const pending = Promise.resolve(write()).then((result) => {
      settled = true;
      return result;
    });
    await vi.waitFor(() => expect(host.writesOf('createOrReplaceWorldbook')).toHaveLength(1));
    return { pending, settled: () => settled, readsBeforeCommit: host.requests.length };
  }

  it('waits for the exact Worldbook persistence event before completing a write', async () => {
    const groupFields = {
      selective: false,
      keysecondary: ['must-not-reactivate-selective-matching'],
      outletName: '剧情出口',
      group: 'weighted-group',
      groupOverride: true,
      groupWeight: 250,
      useGroupScoring: true,
      matchWholeWords: true,
      caseSensitive: false,
      automationId: 'automation-1',
      matchPersonaDescription: true,
      matchCharacterDescription: true,
      matchCharacterPersonality: true,
      matchCharacterDepthPrompt: true,
      matchScenario: true,
      matchCreatorNotes: true,
      triggers: ['normal', 'continue'],
      ignoreBudget: true,
    };
    const persistedData = { entries: { 1: persistedWorldbookEntry(groupFields) } };
    const host = worldbookHost('Primary', persistedData);
    const bridge = ownerBridge(host);

    const write = await submittedWrite(host, () => bridge.createOrReplaceWorldbook!(
      'Primary', [projectedWorldbookEntry(groupFields)], { render: 'debounced' }, persistedData,
    ));
    host.events.emit('worldinfo_updated', 'Other', {});
    await Promise.resolve();
    expect(write.settled()).toBe(false);
    expect(host.requests).toHaveLength(write.readsBeforeCommit);

    host.events.emit('worldinfo_updated', 'Primary', persistedData);
    await expect(write.pending).resolves.toBe(false);
    expect(host.requestPaths().slice(write.readsBeforeCommit)).toEqual(['/api/worldinfo/get']);
    expect(host.events.listening('worldinfo_updated')).toBe(0);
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
    // JS-Slash-Runner's writer persists `recursion.delay_until ?? false`.
    host.hooks.writeWorldbook = (name, entries) => {
      const [entry] = entries as readonly Readonly<{ recursion: Readonly<{ delay_until: number | null }> }>[];
      host.server.worldbooks.set(name, {
        entries: { 1: persistedWorldbookEntry({ delayUntilRecursion: entry?.recursion.delay_until ?? false }) },
      });
      return false;
    };
    const bridge = ownerBridge(host);

    const captured = await bridge.getWorldbook!('Primary');
    expect(captured).toMatchObject([{ recursion: { delay_until: level } }]);
    const write = await submittedWrite(host, () => bridge.createOrReplaceWorldbook!(
      'Primary', captured, { render: 'debounced' }, before,
    ));
    host.events.emit('worldinfo_updated', 'Primary', host.server.worldbooks.get('Primary'));

    await expect(write.pending).resolves.toBe(false);
    expect(host.server.worldbooks.get('Primary')).toMatchObject({ entries: { 1: { delayUntilRecursion: level } } });
    await expect(bridge.getWorldbook!('Primary')).resolves.toEqual(captured);
  });

  it.each([
    ['legacy', 'constant'],
    ['legacy', 'vectorized'],
    ['legacy', 'selective'],
    ['apply', 'constant'],
    ['apply', 'vectorized'],
    ['apply', 'selective'],
  ] as const)('confirms a %s %s target with secondary keys from the Helper raw save', async (path, type) => {
    const before = { entries: { 1: persistedWorldbookEntry({ content: 'before' }) } };
    type HelperEntry = Readonly<{
      content: string;
      strategy: Readonly<{ type: string; keys_secondary: Readonly<{ keys: readonly string[] }> }>;
    }>;
    // JS-Slash-Runner's raw conversion: `selective` follows the strategy
    // type while `keysecondary` keeps the submitted array.
    const toHelperRaw = (entry: HelperEntry) => persistedWorldbookEntry({
      content: entry.content,
      constant: entry.strategy.type === 'constant',
      vectorized: entry.strategy.type === 'vectorized',
      selective: entry.strategy.type === 'selective',
      keysecondary: [...entry.strategy.keys_secondary.keys],
    });
    const host = worldbookHost('Primary', before);
    host.hooks.writeWorldbook = (name, entries) => {
      host.server.worldbooks.set(name, { entries: { 1: toHelperRaw(entries[0] as HelperEntry) } });
      return false;
    };
    const projected = projectedWorldbookEntry({ content: 'target' }) as Readonly<{
      content: string;
      strategy: Readonly<Record<string, unknown>>;
    }>;
    const target = {
      ...projected,
      strategy: { ...projected.strategy, type, keys_secondary: { logic: 'and_any', keys: ['secondary'] } },
    };

    const write = await submittedWrite(host, () => writersOf(host, path).createOrReplaceWorldbook!(
      'Primary', [target], { render: 'debounced' }, before,
    ));
    // The submitted entry keeps its secondary keys; only the comparison is normalized.
    expect(host.writesOf('createOrReplaceWorldbook')[0]?.[1]).toEqual([target]);

    // Genuinely different content or another book still confirms nothing.
    host.events.emit('worldinfo_updated', 'Primary', { entries: { 1: toHelperRaw({ ...target, content: 'stale' }) } });
    host.events.emit('worldinfo_updated', 'Other', host.server.worldbooks.get('Primary'));
    await Promise.resolve();
    expect(write.settled()).toBe(false);

    host.events.emit('worldinfo_updated', 'Primary', host.server.worldbooks.get('Primary'));
    await expect(write.pending).resolves.toBe(false);
    expect(host.events.listening('worldinfo_updated')).toBe(0);
    await expect(ownerBridge(host).getWorldbook!('Primary')).resolves.toMatchObject([{
      strategy: { type, keys_secondary: { keys: type === 'selective' ? ['secondary'] : [] } },
    }]);
  });

  it('waits through the real debounced Worldbook save ordering', async () => {
    const before = { entries: { 1: persistedWorldbookEntry({ content: 'before' }) } };
    const target = { entries: { 1: persistedWorldbookEntry({ content: 'target' }) } };
    const host = worldbookHost('Primary', before);
    const bridge = ownerBridge(host);

    const write = await submittedWrite(host, () => bridge.createOrReplaceWorldbook!(
      'Primary', [projectedWorldbookEntry({ content: 'target' })], { render: 'debounced' }, before,
    ));
    await Promise.resolve();
    expect(write.settled()).toBe(false);

    host.server.worldbooks.set('Primary', target);
    host.events.emit('worldinfo_updated', 'Primary', target);
    await expect(write.pending).resolves.toBe(false);
    expect(host.requests).toHaveLength(write.readsBeforeCommit + 1);
    expect(host.events.listening('worldinfo_updated')).toBe(0);
  });

  it.each(['legacy', 'apply'])('ignores early and stale same-name events through %s writers', async (path) => {
    const createdData = { entries: {} };
    const staleData = { entries: { 1: persistedWorldbookEntry({ content: 'stale' }) } };
    const targetData = { entries: { 1: persistedWorldbookEntry({ content: 'target' }) } };
    const host = worldbookHost('Managed', targetData);
    // Helper announces the created, still empty book before the content save.
    host.hooks.writeWorldbook = () => {
      host.events.emit('worldinfo_updated', 'Managed', createdData);
      return true;
    };

    const write = await submittedWrite(host, () => writersOf(host, path).createOrReplaceWorldbook!(
      'Managed', [projectedWorldbookEntry({ content: 'target' })], { render: 'debounced' }, targetData,
    ));
    expect(write.settled()).toBe(false);

    host.events.emit('worldinfo_updated', 'Managed', staleData);
    await Promise.resolve();
    expect(write.settled()).toBe(false);
    expect(host.requests).toHaveLength(write.readsBeforeCommit);

    host.events.emit('worldinfo_updated', 'Managed', targetData);
    await expect(write.pending).resolves.toBe(true);
    // Apply writers confirm from the event alone; legacy ones reread the saved content.
    expect(host.requests).toHaveLength(path === 'legacy' ? write.readsBeforeCommit + 1 : 0);
    expect(host.events.listening('worldinfo_updated')).toBe(0);
  });

  it('fails closed when the persisted Worldbook cannot be read back', async () => {
    const persistedData = { entries: { 1: persistedWorldbookEntry() } };
    const host = worldbookHost('Primary', persistedData);
    let worldbookReads = 0;
    host.hooks.respond = (request) => {
      if (request.pathname !== '/api/worldinfo/get') return undefined;
      worldbookReads += 1;
      return worldbookReads === 1 ? undefined : { ok: false };
    };
    const bridge = ownerBridge(host);

    const write = await submittedWrite(host, () => bridge.createOrReplaceWorldbook!(
      'Primary', [projectedWorldbookEntry()], { render: 'debounced' }, persistedData,
    ));
    host.events.emit('worldinfo_updated', 'Primary', persistedData);
    await expect(write.pending).rejects.toThrow('Worldbook persistence read failed');
    expect(host.writesOf('createOrReplaceWorldbook')).toHaveLength(1);
    expect(worldbookReads).toBe(2);
    expect(host.events.listening('worldinfo_updated')).toBe(0);
  });
});

describe('Workshop Tavern owner bridge character scripts', () => {
  afterEach(() => { vi.useRealTimers(); });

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

  function scriptBridge(options: Parameters<typeof createTavernHelperHostFixture>[0] = {}) {
    const host = createTavernHelperHostFixture({ tavernHelper: { scripts: [stored] }, ...options });
    const adapter = createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(host.window));
    return { host, adapter };
  }

  async function flushHelperSaveStart(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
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
    await expect(adapter.captureCharacterScripts()).resolves.toMatchObject({
      target: { sessionIndex: 0, avatar: 'character-avatar.png' },
      rawTrees: [stored],
      trees: [{ kind: 'script', script: { id: scriptId, data: { notes: [] } } }],
      hostScriptIds: ['global-script', 'preset-folder', 'preset-script'],
    });
  });

  it('separates stored state from an unsaved switch without losing observations', async () => {
    const { host, adapter } = scriptBridge();
    const release = host.helper.holdSaves();
    host.helper.replaceScriptData(scriptId, { notes: ['typed'] });
    await flushHelperSaveStart();
    // Persistence is the captured value while Helper's save is in flight.
    await expect(adapter.captureCharacterScripts()).resolves.toMatchObject({
      rawTrees: [stored],
    });

    host.helper.setEnabled(scriptId, false);
    await flushHelperSaveStart();
    await expect(adapter.captureCharacterScripts()).resolves.toMatchObject({
      synchronized: false,
      trees: [{ kind: 'script', script: { id: scriptId, enabled: true } }],
    });

    release();
    await host.helper.settle();
    await expect(adapter.captureCharacterScripts()).resolves.toMatchObject({
      rawTrees: [{ ...stored, enabled: false, data: { notes: ['typed'] } }],
    });
  });

  it('captures valid siblings and identifies the invalid script', async () => {
    const invalid = { ...stored, id: 'bad', name: 'Broken tool', button: { buttons: [{ name: 'Run', visible: 'yes' }] } };
    const { adapter } = scriptBridge({ tavernHelper: { scripts: [stored, invalid, { ...stored, id: 'after' }] } });
    await expect(adapter.captureCharacterScripts()).resolves.toMatchObject({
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
    const capture = (await adapter.captureCharacterScripts())!;
    expect(capture.unusableItems).toMatchObject([{ position: 2 }]);
    await adapter.mutateCharacterScripts({ target: capture.target, expectedRawTrees: capture.rawTrees,
      removals: [], updates: [{ kind: 'enabled', id: scriptId, enabled: false }] });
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
      host.helper.replaceScriptData('nested-good', { notes: ['unsaved runtime state'] });
      await flushHelperSaveStart();
      await expect(adapter.captureCharacterScripts()).resolves.toMatchObject({
        synchronized: true,
        unusableItems: [{ position: 2, name: stored.name }],
      });
    } finally { release(); await host.helper.settle(); }
  });

  it('refuses activation before saving if Helper would strip a failed item\'s raw fields', async () => {
    const unobserved = { ...stored, id: 'x'.repeat(257), future_field: { keep: true } };
    const { host, adapter } = scriptBridge({ tavernHelper: { scripts: [stored, unobserved] } });
    const capture = (await adapter.captureCharacterScripts())!;
    await expect(adapter.mutateCharacterScripts({ target: capture.target, expectedRawTrees: capture.rawTrees,
      removals: [], updates: [{ kind: 'enabled', id: scriptId, enabled: false }] })).rejects.toMatchObject({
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
    await expect(adapter.captureCharacterScripts()).resolves.toMatchObject({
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
      const capture = (await scope.captureCharacterScripts())!;
      expect(capture.trees.flatMap(item => item.kind === 'script' ? [item.script.id] : []))
        .toEqual([scriptId, 'after']);
      expect(capture.unusableItems).toMatchObject([{ id: 'runtime-data', position: 2 }]);
      expect(capture.rawTrees).toEqual(raw);
    } finally { scope.close(); }
  });

  it('merges a switch change into the stored script, keeping its saved state', async () => {
    const { host, adapter } = scriptBridge({
      tavernHelper: { scripts: [{ ...stored, data: { notes: ['saved'] } }], variables: { mood: 'calm' } },
    });
    const capture = await adapter.captureCharacterScripts();
    if (capture === null) throw new TypeError('Expected script capture');

    await adapter.mutateCharacterScripts({
      target: capture.target,
      expectedRawTrees: capture.rawTrees,
      removals: [],
      updates: [{ kind: 'enabled', id: scriptId, enabled: false }],
    });

    expect(host.server.read().data.extensions.tavern_helper).toEqual({
      scripts: [{ ...stored, enabled: false, data: { notes: ['saved'] } }],
      variables: { mood: 'calm' },
    });
    expect(host.helper.runningScripts()).toEqual([]);
  });

  it('reports a script switch changed during editor refresh without resetting Helper', async () => {
    const { host, adapter } = scriptBridge();
    const capture = await adapter.captureCharacterScripts();
    if (capture === null) throw new TypeError('Expected script capture');
    host.context.selectCharacterById.mockImplementation(async () => {
      host.helper.setEnabled(scriptId, true);
      await host.helper.settle();
    });

    await expect(adapter.mutateCharacterScripts({
      target: capture.target,
      expectedRawTrees: capture.rawTrees,
      removals: [],
      updates: [{ kind: 'enabled', id: scriptId, enabled: false }],
    })).rejects.toMatchObject({
      submission: 'unknown',
      diagnostic: { field: 'character-scripts', reason: 'character-response-invalid' },
      cause: { hostPhase: 'character-scripts' },
    });
    expect(host.server.read().data.extensions.tavern_helper).toMatchObject({ scripts: [{ id: scriptId, enabled: true }] });
    expect(host.helper.runningScripts()).toEqual([{ id: scriptId, content: stored.content }]);
  });

  it('waits for a skipped editor refresh without resubmitting or reactivating scripts', async () => {
    vi.useFakeTimers();
    // With complete settings, Helper skips its equal-value save; only native
    // editor refresh can replace the old form JSON after the owner writes.
    const { host, adapter } = scriptBridge({ tavernHelper: { scripts: [stored], variables: {} } });
    const capture = (await adapter.captureCharacterScripts())!;
    const activate = vi.spyOn(host.window as unknown as { replaceScriptTrees(trees: unknown, options: unknown): void }, 'replaceScriptTrees');
    host.editor.chatSaving = true;
    const before = host.editor.field.value;
    const pending = adapter.mutateCharacterScripts({ target: capture.target, expectedRawTrees: capture.rawTrees,
      removals: [], updates: [{ kind: 'enabled', id: scriptId, enabled: false }] }).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(500);
    expect(host.server.read().data.extensions.tavern_helper).toMatchObject({ scripts: [{ enabled: false }] });
    expect(host.helper.runningScripts()).toEqual([]);
    expect(host.editor.field.value).toBe(before);

    host.editor.chatSaving = false;
    await vi.advanceTimersByTimeAsync(100);
    expect(await pending).toBeUndefined();
    expect(JSON.parse(host.editor.field.value)).toMatchObject({ data: { extensions: { tavern_helper: {
      scripts: [{ id: scriptId, enabled: false }],
    } } } });
    expect(host.merges).toHaveLength(1);
    expect(activate).toHaveBeenCalledOnce();
  });

  it.each(['editor-unavailable', 'helper-scripts'])('rejects %s instead of retrying or repairing it', async (phase) => {
    const { host, adapter } = scriptBridge();
    const capture = (await adapter.captureCharacterScripts())!;
    host.context.selectCharacterById.mockImplementation(async () => {
      if (phase === 'editor-unavailable') host.editor.field.remove();
      else Object.assign(host.window, { getScriptTrees: () => [stored] });
    });
    const failure = await adapter.mutateCharacterScripts({ target: capture.target, expectedRawTrees: capture.rawTrees,
      removals: [], updates: [{ kind: 'enabled', id: scriptId, enabled: false }] }).catch((error: unknown) => error);
    expect(failure).toMatchObject({ submission: 'unknown', diagnostic: { reason: 'character-response-invalid' } });
    expect(readHostFailureEvidence(failure)).toMatchObject({ hostOperation: 'refreshCharacterEditor', hostPhase: phase });
  });

  it('stops retrying a stale editor when its local synchronization budget expires', async () => {
    vi.useFakeTimers();
    const syncBudgetMs = 30_000;
    const { host, adapter } = scriptBridge({ tavernHelper: { scripts: [stored], variables: {} } });
    const capture = (await adapter.captureCharacterScripts())!;
    host.editor.chatSaving = true;
    const before = host.editor.field.value;
    const failure = adapter.mutateCharacterScripts({ target: capture.target, expectedRawTrees: capture.rawTrees,
      removals: [], updates: [{ kind: 'enabled', id: scriptId, enabled: false }] }).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(syncBudgetMs);
    const error = await failure;
    expect(error).toMatchObject({ submission: 'unknown', diagnostic: { reason: 'host-operation-timeout' } });
    expect(readHostFailureEvidence(error)).toMatchObject({
      hostOperation: 'refreshCharacterEditor', hostPhase: 'editor-json', deadlineMs: syncBudgetMs,
    });
    host.editor.chatSaving = false;
    await vi.advanceTimersByTimeAsync(syncBudgetMs);
    expect(host.editor.field.value).toBe(before);
    expect(host.merges).toHaveLength(1);
    expect(host.server.read().data.extensions.tavern_helper).toMatchObject({ scripts: [{ enabled: false }] });
  });

  it('stops before another refresh when the selected character changes during the wait', async () => {
    vi.useFakeTimers();
    const { host, adapter } = scriptBridge({ tavernHelper: { scripts: [stored], variables: {} } });
    const capture = (await adapter.captureCharacterScripts())!;
    host.editor.chatSaving = true;
    const failure = adapter.mutateCharacterScripts({ target: capture.target, expectedRawTrees: capture.rawTrees,
      removals: [], updates: [{ kind: 'enabled', id: scriptId, enabled: false }] }).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(100);
    host.context.characters[0]!.avatar = 'other-character.png';
    host.editor.chatSaving = false;
    host.editor.field.value = 'other character form';
    await vi.advanceTimersByTimeAsync(100);
    expect(await failure).toMatchObject({ submission: 'unknown', cause: { hostPhase: 'character-identity' } });
    expect(host.editor.field.value).toBe('other character form');
    expect(host.merges).toHaveLength(1);
  });

  it('retains an in-flight refresh past the local budget and outer write deadline', async () => {
    vi.useFakeTimers();
    const { host, adapter } = scriptBridge();
    const capture = (await adapter.captureCharacterScripts())!;
    let release!: () => void;
    host.context.selectCharacterById.mockImplementation(() => new Promise<void>(resolve => { release = resolve; }));
    const writer = createApplyWriter(() => true);
    let ownerWrite!: Promise<void>;
    const failure = writer.write('character-scripts', () => {
      ownerWrite = adapter.mutateCharacterScripts({
        target: capture.target, expectedRawTrees: capture.rawTrees,
        removals: [], updates: [{ kind: 'enabled', id: scriptId, enabled: false }],
      });
      return ownerWrite;
    }).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(HOST_WRITE_TIMEOUT_MS);
    expect(await failure).toMatchObject({ reason: 'host-operation-timeout' });
    expect(writer.state.pendingWrite).toBeDefined();
    release();
    await writer.state.pendingWrite;
    const evidence = readHostFailureEvidence(await ownerWrite.catch((error: unknown) => error));
    expect(evidence).toMatchObject({ hostPhase: 'editor-refresh', deadlineMs: 30_000 });
    expect(evidence).not.toHaveProperty('timerLagMs');
    expect(writer.state.writes).toMatchObject([{ target: 'character-scripts', outcome: 'unknown' }]);
    expect(host.merges).toHaveLength(1);
  });

  it('refuses an entry-list settings field before any request', async () => {
    const { host, adapter } = scriptBridge({
      tavernHelper: [['scripts', [stored]], ['variables', {}]],
    });
    const capture = await adapter.captureCharacterScripts();
    if (capture === null) throw new TypeError('Expected script capture');

    const failure = await adapter.mutateCharacterScripts({
      target: capture.target,
      expectedRawTrees: capture.rawTrees,
      removals: [scriptId],
      updates: [],
    }).catch((error: unknown) => error);

    expect(failure).toMatchObject({
      submission: 'not-submitted',
      diagnostic: { field: 'character-scripts', reason: 'target-scripts-not-writable' },
    });
    expect(host.merges).toEqual([]);
  });

  it('reads Helper\'s character switch, or nothing without Helper settings', async () => {
    const enabled = scriptBridge();
    await expect(enabled.adapter.readEnvironment()).resolves.toMatchObject({
      environment: { scriptExecution: { characterEnabled: true } },
      coverage: { scriptExecution: true },
    });
    const disabled = scriptBridge({ characterScriptsEnabled: false });
    await expect(disabled.adapter.readEnvironment()).resolves.toMatchObject({
      environment: { scriptExecution: { characterEnabled: false } },
    });
    delete disabled.host.context.extensionSettings.tavern_helper;
    await expect(disabled.adapter.readEnvironment()).resolves.toMatchObject({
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
    await expect(adapter.readEnvironment()).resolves.toMatchObject({
      environment: { scriptExecution: { characterEnabled: false } },
    });
    expect(host.helper.runningScripts()).toEqual([]);

    // The user accepts Helper's embedded-script prompt.
    host.helper.setCharacterScriptsEnabled(true);
    await expect(adapter.readEnvironment()).resolves.toMatchObject({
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
    await expect(adapter.readEnvironment()).resolves.toMatchObject({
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
    await expect(adapter.readEnvironment()).resolves.toMatchObject({
      environment: { scriptExecution: null },
      coverage: { scriptExecution: false },
    });
    const capture = await adapter.captureCharacterScripts();
    if (capture === null) throw new TypeError('Expected script capture');

    await expect(adapter.mutateCharacterScripts({
      target: capture.target,
      expectedRawTrees: capture.rawTrees,
      removals: [],
      updates: [{ kind: 'enabled', id: scriptId, enabled: false }],
    })).rejects.toMatchObject({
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
    await expect(adapter.readEnvironment()).resolves.toMatchObject({
      environment: { scriptExecution: { characterEnabled: true } },
    });
    const capture = await adapter.captureCharacterScripts();
    if (capture === null) throw new TypeError('Expected script capture');

    await adapter.mutateCharacterScripts({
      target: capture.target,
      expectedRawTrees: capture.rawTrees,
      removals: [],
      updates: [{ kind: 'enabled', id: scriptId, enabled: false }],
    });
    expect(host.server.read().data.extensions.tavern_helper).toMatchObject({
      scripts: [{ ...stored, enabled: false }],
    });
    expect(host.server.read('character-avatar_1.png').data.extensions).toEqual({ world: '' });
  });

  it('leaves the switch unknown when Helper does not state its release', async () => {
    const { host } = scriptBridge();
    const source = { ...(host.window as unknown as Record<string, unknown>) };
    delete source.getTavernHelperVersion;
    const adapter = createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(source as unknown as Window));
    await expect(adapter.readEnvironment()).resolves.toMatchObject({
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
    const host = createOwnerHost();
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
    host.events.emit('world_info_activated', accepted);
    expect(activated).toEqual([accepted]);

    let hostResumed = false;
    const hostWait = Promise.all(host.events.emit('GENERATION_AFTER_COMMANDS', 'normal', {}, false)).then(() => {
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

    host.events.emit('generation_ended', 3);
    host.events.emit('generation_stopped');
    expect(ended).toBe(2);
    start.stop();
    end.stop();
    activation.stop();
    expect(host.events.subscribed()).toEqual([]);
  });

  it('reads the current character Regex scope and owns one scan-only prompt', () => {
    const regexScripts = [{ id: 'pool', replaceString: 'template', placement: [5] }];
    const extensionPrompts: Record<string, unknown> = { other: { value: 'kept' } };
    let characterId: number | undefined = 2;
    const host = createOwnerHost();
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
    expect(() => setScanInput('')).toThrow('scan input');
  });
});

describe('Workshop Tavern owner bridge host lookup', () => {
  it('looks each Helper function up when its bridge operation runs', async () => {
    const host = createOwnerHost();
    host.page.characterId = 'first.png';
    host.page.characterName = 'First';
    const bridge = ownerBridge(host);
    const replacedWrites: unknown[][] = [];
    Object.assign(host.globals, {
      getCurrentCharacterId: () => 'second.png',
      getCurrentCharacterName: () => 'Second',
      createOrReplaceWorldbook: async (name: string, ...rest: unknown[]) => {
        replacedWrites.push([name, ...rest]);
        host.server.worldbooks.set(name, { entries: {} });
        host.events.emit('worldinfo_updated', name, { entries: {} });
      },
    });

    expect(bridge.getCurrentCharacterId!()).toBe('second.png');
    expect(bridge.getCurrentCharacterName!()).toBe('Second');
    await bridge.createOrReplaceWorldbook!('Managed', [], {}, null);
    expect(replacedWrites).toEqual([['Managed', [], {}]]);
    expect(host.writes).toEqual([]);
  });

  it('reports a Worldbook writer that disappeared after bridge creation as not submitted', async () => {
    const host = createOwnerHost();
    const bridge = ownerBridge(host);
    delete host.globals.createOrReplaceWorldbook;

    const failure = await Promise.resolve(bridge.createOrReplaceWorldbook!('Managed', [], {}, null))
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({ ...NOT_SUBMITTED, cause: { reason: 'host-capability-unavailable' } });
  });

  it('reports a native Worldbook save that disappeared after its probe as not submitted', async () => {
    const host = worldbookHost('Primary', { entries: { primary: { uid: 7, disable: false } } }, { nativeWorldbooks: true });
    const bridge = ownerBridge(host);
    // The probe passes; the write that follows finds no writer.
    const { saveWorldInfo, ...withoutSave } = host.context;
    let probed = false;
    host.globals.SillyTavern = {
      getContext: () => {
        const context = probed ? withoutSave : { ...withoutSave, saveWorldInfo };
        probed = true;
        return context;
      },
    };

    const failure = await Promise.resolve(bridge.setWorkshopWorldbookEntriesEnabled!(
      'Primary', [{ uid: 7, expectedEnabled: true, enabled: false }],
    )).catch((error: unknown) => error);
    expect(failure).toMatchObject({ ...NOT_SUBMITTED, cause: { reason: 'host-capability-unavailable' } });
    expect(host.writes).toEqual([]);
  });

  it('classifies a settings save that disappeared before a rebind as an unavailable capability', async () => {
    const host = bindingsHost();
    const bridge = ownerBridge(host);
    delete host.context.saveSettingsDebounced;

    const failure = await rebind(bridge).catch((error: unknown) => error);
    // The bindings were already submitted when the save turned out to be missing.
    expect(host.writesOf('setCurrentCharLorebooks')).toHaveLength(1);
    expect(diagnoseTavernHostFailure(failure)).toEqual({ reason: 'host-capability-unavailable' });
  });
});
