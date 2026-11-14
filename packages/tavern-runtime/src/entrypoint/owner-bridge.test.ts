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

function withRequiredOwnerCapabilities(
  source: Window,
  capabilities: Readonly<{
    eventRemoveListener?: (
      event: string,
      listener: (...args: unknown[]) => void,
    ) => unknown;
    setCurrentCharLorebooks?: (bindings: unknown) => unknown;
  }> = {},
): Window {
  const sourceRecord = source as unknown as Record<string, unknown>;
  const sillyTavern = sourceRecord.SillyTavern as Readonly<{
    getContext?: (...args: unknown[]) => unknown;
  }> | undefined;
  const getContext = sillyTavern?.getContext;
  const defaultGetOneCharacter = vi.fn(async () => undefined);
  const defaultSelectCharacterById = vi.fn(async () => undefined);
  const defaultReloadCurrentChat = vi.fn(async () => undefined);
  return {
    document,
    fetch: vi.fn(),
    eventRemoveListener: vi.fn(),
    setCurrentCharLorebooks: vi.fn(),
    ...sourceRecord,
    ...capabilities,
    ...(typeof getContext === 'function'
      ? {
          SillyTavern: {
            ...sillyTavern,
            getContext: (...args: unknown[]) => {
              const context = getContext.apply(sillyTavern, args);
              return {
                getRequestHeaders: () => ({}),
                getPresetManager: () => null,
                getOneCharacter: defaultGetOneCharacter,
                selectCharacterById: defaultSelectCharacterById,
                reloadCurrentChat: defaultReloadCurrentChat,
                saveSettingsDebounced: vi.fn(),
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

function ownerSource(overrides: Readonly<Record<string, unknown>>): Window {
  return {
    eventOn: vi.fn(() => ({ stop: vi.fn() })),
    getCurrentCharacterId: vi.fn(),
    getCurrentCharacterName: vi.fn(),
    getWorldbookNames: vi.fn(),
    getCharWorldbookNames: vi.fn(),
    getWorldbook: vi.fn(),
    getTavernRegexes: vi.fn(),
    createOrReplaceWorldbook: vi.fn(),
    rebindCharWorldbooks: vi.fn(),
    builtin: { saveSettings: vi.fn(async () => undefined) },
    ...overrides,
  } as unknown as Window;
}

/** Models a still-live bridge published before apply submission support. */
function legacyOwnerAdapter(bridge: Readonly<Record<string, unknown>>) {
  const legacy = { ...bridge };
  delete legacy.applyWorldbookWrites;
  return createSillyTavernWorkshopAdapter(legacy);
}

function setCharacterEditorJsonData(value: string): void {
  const field = document.createElement('input');
  field.id = 'character_json_data';
  field.value = value;
  document.body.replaceChildren(field);
}

function bridgeConstructionFailure(source: Window): unknown {
  try {
    createWorkshopTavernOwnerBridge(source);
  } catch (error) {
    return error;
  }
  return undefined;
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
});

describe('Workshop apply Worldbook submissions', () => {
  it.each(['managed', 'primary'])('bounds the %s commit event wait without persistence reads', async (kind) => {
    vi.useFakeTimers();
    try {
      const listeners = new Map<string, (...args: unknown[]) => void>();
      const eventOn = vi.fn((event: string, listener: (...args: unknown[]) => void) => listeners.set(event, listener));
      const eventRemoveListener = vi.fn((event: string) => listeners.delete(event));
      const fetch = vi.fn();
      const source = withRequiredOwnerCapabilities(ownerSource({
        eventOn,
        eventRemoveListener,
        fetch,
        createOrReplaceWorldbook: vi.fn(async () => true),
        SillyTavern: { getContext: () => ({ saveWorldInfo: vi.fn(), reloadWorldInfoEditor: vi.fn() }) },
      }));
      const writers = createWorkshopTavernOwnerBridge(source).applyWorldbookWrites as Record<string, (...args: unknown[]) => Promise<unknown>>;
      const raw = { entries: { target: { uid: 7, disable: false } } };
      const outcome = (kind === 'managed'
        ? writers.createOrReplaceWorldbook!('Managed', [], { render: 'debounced' }, null)
        : writers.setWorkshopWorldbookEntriesEnabled!('Primary', [{ uid: 7, expectedEnabled: true, enabled: false }], requireCanonicalJson(raw)))
        .catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(HOST_WRITE_TIMEOUT_MS);
      expect(await outcome).toMatchObject({ reason: 'host-operation-timeout', timeoutMs: HOST_WRITE_TIMEOUT_MS });
      expect(fetch).not.toHaveBeenCalled();
      expect(eventRemoveListener).toHaveBeenCalledWith('worldinfo_updated', expect.any(Function));
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['invalid JSON', '{', 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED'],
    ['invalid book shape', '[]', 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT'],
    ['missing UID', requireCanonicalJson({ entries: {} }), 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT'],
    ['duplicate UID', requireCanonicalJson({ entries: { a: { uid: 7 }, b: { uid: 7 } } }), 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT'],
    ['stale switch', requireCanonicalJson({ entries: { a: { uid: 7, disable: true } } }), 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT'],
  ])('rejects primary preflight raw with %s before submission', async (_label, raw, code) => {
    const fetch = vi.fn();
    const saveWorldInfo = vi.fn();
    const source = withRequiredOwnerCapabilities(ownerSource({
      fetch,
      SillyTavern: { getContext: () => ({ saveWorldInfo, reloadWorldInfoEditor: vi.fn() }) },
    }));
    const writers = createWorkshopTavernOwnerBridge(source).applyWorldbookWrites as Record<string, (...args: unknown[]) => Promise<unknown>>;
    await expect(writers.setWorkshopWorldbookEntriesEnabled!(
      'Primary', [{ uid: 7, expectedEnabled: true, enabled: false }], raw,
    )).rejects.toMatchObject({ code });
    expect(saveWorldInfo).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reports a managed writer removed before submission without issuing reads', async () => {
    const fetch = vi.fn();
    const source = withRequiredOwnerCapabilities(ownerSource({
      fetch,
      SillyTavern: { getContext: () => ({}) },
    }));
    const writers = createWorkshopTavernOwnerBridge(source).applyWorldbookWrites as Record<string, (...args: unknown[]) => Promise<unknown>>;
    delete (source as unknown as Record<string, unknown>).createOrReplaceWorldbook;
    await expect(writers.createOrReplaceWorldbook!('Managed', [], {}, null)).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED',
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('Workshop Tavern lifecycle bridge', () => {
  it('forwards saved Worldbook events and unsubscribes on teardown', () => {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const source = withRequiredOwnerCapabilities(ownerSource({
      eventOn: (event: string, listener: (...args: unknown[]) => void) => listeners.set(event, listener),
      eventRemoveListener: (event: string) => listeners.delete(event),
      SillyTavern: { getContext: () => ({ getRequestHeaders: () => ({}) }) },
    }));
    const bridge = createWorkshopTavernOwnerBridge(source);
    const changed: string[] = [];
    const subscribe = bridge.onWorldbookChanged as (listener: (name: string) => void) => { stop(): void };
    const subscription = subscribe((name) => changed.push(name));
    listeners.get('worldinfo_updated')?.('Primary', { entries: {} });
    expect(changed).toEqual(['Primary']);
    subscription.stop();
    subscription.stop();
    listeners.get('worldinfo_updated')?.('Primary', { entries: {} });
    expect(changed).toEqual(['Primary']);
  });

  it('attributes a missing browser structuredClone instead of host data', () => {
    const source = {
      eventOn: vi.fn(),
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getCharWorldbookNames: vi.fn(),
      setCurrentCharLorebooks: vi.fn(),
      eventRemoveListener: vi.fn(),
      createOrReplaceWorldbook: vi.fn(),
      builtin: { saveSettings: vi.fn(async () => undefined) },
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({}),
          extensionSettings: { regex: [{ id: 'global' }] },
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );
    const originalStructuredClone = globalThis.structuredClone;
    try {
      Object.defineProperty(globalThis, 'structuredClone', {
        value: undefined,
        configurable: true,
      });
      expect(() => (bridge.getWorkshopGlobalRegexes as () => unknown)())
        .toThrow('structuredClone is unavailable in this browser');
    } finally {
      Object.defineProperty(globalThis, 'structuredClone', {
        value: originalStructuredClone,
        configurable: true,
      });
    }
  });

  it('classifies missing host interfaces with their names instead of unknown errors', () => {
    const source = {
      fetch: vi.fn(),
      eventOn: vi.fn(),
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getCharWorldbookNames: vi.fn(),
      setCurrentCharLorebooks: vi.fn(),
      eventRemoveListener: vi.fn(),
      builtin: { saveSettings: vi.fn() },
      SillyTavern: {
        getContext: () => ({ getRequestHeaders: () => ({}) }),
      },
    } as unknown as Window;

    const missingRunnerApi = bridgeConstructionFailure(
      withRequiredOwnerCapabilities(source),
    );
    expect(missingRunnerApi).toBeInstanceOf(WorkshopBootstrapError);
    expect(missingRunnerApi).toMatchObject({
      reason: 'host-api-missing',
      capability: 'createOrReplaceWorldbook',
    });

    const missingContextApi = bridgeConstructionFailure({
      ...source,
      document,
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({}),
          getOneCharacter: vi.fn(),
          reloadCurrentChat: vi.fn(),
        }),
      },
    } as unknown as Window);
    expect(missingContextApi).toMatchObject({
      reason: 'host-api-missing',
      capability: 'selectCharacterById',
    });
    expect(bridgeConstructionFailure({
      ...source,
      document,
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({}),
          getOneCharacter: vi.fn(),
          selectCharacterById: vi.fn(),
          reloadCurrentChat: vi.fn(),
        }),
      },
    } as unknown as Window)).toMatchObject({
      reason: 'host-api-missing',
      capability: 'saveSettingsDebounced',
    });
  });

  /** Helper's eventOn over one in-memory SillyTavern event source. */
  function tavernEvents() {
    const listeners = new Map<string, Set<(...args: unknown[]) => unknown>>();
    return {
      eventOn: vi.fn((event: string, listener: (...args: unknown[]) => unknown) => {
        const registered = listeners.get(event) ?? new Set();
        registered.add(listener);
        listeners.set(event, registered);
      }),
      eventRemoveListener: vi.fn((event: string, listener: (...args: unknown[]) => unknown) => {
        listeners.get(event)?.delete(listener);
      }),
      emit: (event: string) => {
        for (const listener of [...listeners.get(event) ?? []]) listener();
      },
    };
  }

  /** The settings document SillyTavern returns, holding one charLore record. */
  function persistedSettingsResponse(extraBooks: readonly string[]) {
    return {
      ok: true,
      json: async () => ({
        settings: JSON.stringify({
          world_info_settings: { world_info: { charLore: [{ name: 'character', extraBooks }] } },
        }),
        world_names: [],
      }),
    };
  }

  it('confirms additional bindings in the distinct form SillyTavern reads', async () => {
    const { eventOn, eventRemoveListener, emit } = tavernEvents();
    let pendingAdditional: readonly string[] = ['Existing'];
    let persistedAdditional: readonly string[] = ['Existing'];
    const setCurrentCharLorebooks = vi.fn((bindings: { additional: readonly string[] }) => {
      // A host that saves the set it reads drops duplicates and empty names.
      pendingAdditional = [...new Set(bindings.additional.filter((name) => name !== ''))];
    });
    const saveSettingsDebounced = vi.fn(() => {
      persistedAdditional = pendingAdditional;
      emit('settings_updated');
    });
    const source = ownerSource({
      fetch: vi.fn(async () => persistedSettingsResponse(persistedAdditional)),
      eventOn,
      eventRemoveListener,
      getCurrentCharacterId: vi.fn(() => 'character.png'),
      getCharWorldbookNames: vi.fn(() => ({ primary: 'Primary', additional: ['Existing'] })),
      setCurrentCharLorebooks,
      SillyTavern: {
        getContext: () => ({ getRequestHeaders: () => ({}), saveSettingsDebounced }),
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(withRequiredOwnerCapabilities(source));
    const rebind = bridge.rebindWorkshopCharacterWorldbooks as (
      expectedCharacterId: string,
      expectedBindings: unknown,
      targetBindings: unknown,
    ) => Promise<void>;

    await expect(rebind(
      'character.png',
      { primary: 'Primary', additional: ['Existing'] },
      { primary: 'Primary', additional: ['Existing', 'Managed', '', 'Managed'] },
    )).resolves.toBeUndefined();
    expect(persistedAdditional).toEqual(['Existing', 'Managed']);
  });

  it('reloads the host Worldbook list before binding a book it does not name yet', async () => {
    const { eventOn, eventRemoveListener, emit } = tavernEvents();
    // The list this page loaded; the first reload predates the new book, as on TauriTavern.
    const listed = ['Existing'];
    let staleListReloads = 1;
    const updateWorldInfoList = vi.fn(async () => {
      if (staleListReloads > 0) { staleListReloads -= 1; return; }
      listed.push('Managed');
    });
    let pendingAdditional: readonly string[] = ['Existing'];
    let persistedAdditional: readonly string[] = ['Existing'];
    // Tavern Helper binds only books SillyTavern's list names.
    const setCurrentCharLorebooks = vi.fn((bindings: { additional: readonly string[] }) => {
      const unlisted = bindings.additional.filter((name) => !listed.includes(name));
      if (unlisted.length > 0) throw new Error(`Worldbooks were not found: ${unlisted.join(', ')}`);
      pendingAdditional = bindings.additional;
    });
    const saveSettingsDebounced = vi.fn(() => {
      persistedAdditional = pendingAdditional;
      emit('settings_updated');
    });
    const source = ownerSource({
      fetch: vi.fn(async () => persistedSettingsResponse(persistedAdditional)),
      eventOn,
      eventRemoveListener,
      getCurrentCharacterId: vi.fn(() => 'character.png'),
      getCharWorldbookNames: vi.fn(() => ({ primary: 'Primary', additional: ['Existing'] })),
      getWorldbookNames: vi.fn(() => [...listed]),
      setCurrentCharLorebooks,
      SillyTavern: {
        getContext: () => ({ getRequestHeaders: () => ({}), saveSettingsDebounced, updateWorldInfoList }),
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(withRequiredOwnerCapabilities(source));
    const rebind = bridge.rebindWorkshopCharacterWorldbooks as (
      expectedCharacterId: string,
      expectedBindings: unknown,
      targetBindings: unknown,
    ) => Promise<void>;

    await rebind(
      'character.png',
      { primary: 'Primary', additional: ['Existing'] },
      { primary: 'Primary', additional: ['Existing', 'Managed'] },
    );

    expect(updateWorldInfoList).toHaveBeenCalledTimes(2);
    expect(setCurrentCharLorebooks).toHaveBeenCalledOnce();
    expect(persistedAdditional).toEqual(['Existing', 'Managed']);
  });

  it('exposes narrow lifecycle operations with durable binding confirmation', async () => {
    const listener = vi.fn();
    const { eventOn, eventRemoveListener, emit } = tavernEvents();
    const getCurrentCharacterId = vi.fn(() => 'character.png');
    const currentBindings = { primary: 'Primary', additional: ['Existing'] };
    const targetBindings = {
      primary: 'Primary',
      additional: ['Existing', 'Managed'],
    };
    const getCharWorldbookNames = vi.fn(() => currentBindings);
    let pendingAdditional = currentBindings.additional;
    let persistedAdditional = currentBindings.additional;
    let persistSettings = true;
    const setCurrentCharLorebooks = vi.fn((bindings: unknown) => {
      pendingAdditional = (bindings as { additional: string[] }).additional;
    });
    // SillyTavern's debounced save emits settings_updated only after a successful save.
    const saveSettingsDebounced = vi.fn(() => {
      if (!persistSettings) return;
      persistedAdditional = pendingAdditional;
      emit('settings_updated');
    });
    // Helper's immediate save would submit the same settings a second time.
    const saveSettings = vi.fn(async () => undefined);
    let persistedSettingsOverride: string | null = null;
    const fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        settings: persistedSettingsOverride ?? JSON.stringify({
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
      }),
    }));
    const source = ownerSource({
      fetch,
      eventOn,
      getCurrentCharacterId,
      getCharWorldbookNames,
      replaceTavernRegexes: vi.fn(),
      setCurrentCharLorebooks,
      eventRemoveListener,
      builtin: { saveSettings },
      SillyTavern: {
        getContext: () => ({ getRequestHeaders: () => ({}), saveSettingsDebounced }),
      },
    });

    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );
    const subscription = (
      bridge.onChatChanged as (callback: () => void) => { stop(): void }
    )(listener);
    subscription.stop();
    subscription.stop();

    expect(eventOn).toHaveBeenCalledWith('chat_id_changed', listener);
    expect(eventRemoveListener).toHaveBeenCalledOnce();
    expect(eventRemoveListener).toHaveBeenCalledWith(
      'chat_id_changed',
      listener,
    );
    expect(bridge).not.toHaveProperty('eventOn');
    expect(bridge).not.toHaveProperty('setCurrentCharLorebooks');
    expect(bridge).not.toHaveProperty('saveSettings');
    const rebind = bridge.rebindWorkshopCharacterWorldbooks as (
      expectedCharacterId: string,
      expectedBindings: unknown,
      targetBindings: unknown,
    ) => Promise<void>;
    // The adapter observes additional books as SillyTavern reads them: distinct and non-empty.
    getCharWorldbookNames.mockReturnValue({ primary: 'Primary', additional: ['Existing', '', 'Existing'] });
    persistedAdditional = ['Existing', '', 'Existing'];
    await rebind('character.png', currentBindings, targetBindings);
    getCharWorldbookNames.mockReturnValue(currentBindings);
    expect(setCurrentCharLorebooks).toHaveBeenCalledWith(
      { additional: targetBindings.additional },
    );
    expect(saveSettingsDebounced).toHaveBeenCalledOnce();
    persistSettings = false;
    persistedAdditional = currentBindings.additional;
    vi.useFakeTimers();
    let unsaved: unknown;
    try {
      const outcome = rebind('character.png', currentBindings, targetBindings)
        .catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(HOST_READ_TIMEOUT_MS);
      unsaved = await outcome;
    } finally {
      vi.useRealTimers();
    }
    expect(unsaved).toMatchObject({ message: 'SillyTavern settings persistence was not confirmed' });
    // A decodable readback that lacks the target is not a settings structure error.
    expect(diagnoseTavernHostFailure(unsaved)).toEqual({ reason: 'readback-mismatch' });
    expect(setCurrentCharLorebooks).toHaveBeenCalledTimes(2);
    expect(saveSettingsDebounced).toHaveBeenCalledTimes(2);
    persistSettings = true;
    persistedSettingsOverride = JSON.stringify({ world_info_settings: {} });
    const malformed = await rebind(
      'character.png',
      currentBindings,
      targetBindings,
    ).catch((error: unknown) => error);
    expect(diagnoseTavernHostFailure(malformed)).toEqual({ reason: 'settings-response-invalid' });
    persistedSettingsOverride = '{';
    await expect(rebind(
      'character.png',
      currentBindings,
      targetBindings,
    )).rejects.toThrow('persistence was not confirmed');
    persistedSettingsOverride = JSON.stringify({
      world_info_settings: {
        world_info: {
          charLore: [
            { name: 'character', extraBooks: targetBindings.additional },
            { name: 'character', extraBooks: targetBindings.additional },
          ],
        },
      },
    });
    await expect(rebind(
      'character.png',
      currentBindings,
      targetBindings,
    )).rejects.toThrow('persistence was not confirmed');
    expect(setCurrentCharLorebooks).toHaveBeenCalledTimes(2);
    expect(saveSettingsDebounced).toHaveBeenCalledTimes(2);
    persistedSettingsOverride = JSON.stringify({
      world_info_settings: {
        world_info: {
          charLore: [{
            name: 'character',
            extraBooks: ['Changed in another client'],
          }],
        },
      },
    });
    await expect(rebind(
      'character.png',
      currentBindings,
      targetBindings,
    )).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
    });
    expect(setCurrentCharLorebooks).toHaveBeenCalledTimes(2);
    getCharWorldbookNames.mockReturnValue({
      primary: 'Locally changed',
      additional: ['Existing'],
    });
    await expect(rebind(
      'character.png',
      currentBindings,
      targetBindings,
    )).rejects.toThrow('character bindings changed');
    getCurrentCharacterId.mockReturnValue('other.png');
    await expect(rebind(
      'character.png',
      currentBindings,
      targetBindings,
    )).rejects.toThrow(
      'binding target changed',
    );
    expect(setCurrentCharLorebooks).toHaveBeenCalledTimes(2);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it.each(['legacy', 'apply'].flatMap(path => ['deferred', 'stale-save'].map(host => ({ path, host }))))(
    'confirms $path bindings after $host settings saves without releasing early', async ({ path, host }) => {
    vi.useFakeTimers();
    try {
      const { eventOn, eventRemoveListener, emit } = tavernEvents();
      const currentBindings = { primary: 'Primary', additional: ['Existing'] };
      const targetBindings = { primary: 'Primary', additional: ['Existing', 'Managed'] };
      let pendingAdditional = currentBindings.additional;
      let persistedAdditional = currentBindings.additional;
      const persistLater = () => setTimeout(() => {
        persistedAdditional = pendingAdditional;
        emit('settings_updated');
      }, 1_000);
      // The debounced save runs later; so does native saveSettings while settings
      // load or a response-length override is active.
      const saveSettingsDebounced = vi.fn(() => {
        if (host === 'stale-save') emit('settings_updated');
        persistLater();
      });
      const source = ownerSource({
        fetch: vi.fn(async () => persistedSettingsResponse(persistedAdditional)),
        eventOn,
        eventRemoveListener,
        getCurrentCharacterId: vi.fn(() => 'character.png'),
        getCharWorldbookNames: vi.fn(() => currentBindings),
        setCurrentCharLorebooks: vi.fn((bindings: unknown) => {
          pendingAdditional = (bindings as { additional: string[] }).additional;
        }),
        SillyTavern: { getContext: () => ({ getRequestHeaders: () => ({}), saveSettingsDebounced }) },
      });
       const bridge = createWorkshopTavernOwnerBridge(withRequiredOwnerCapabilities(source));
       const writers = path === 'apply' ? bridge.applyWorldbookWrites as Record<string, unknown> : bridge;
       const rebind = writers.rebindWorkshopCharacterWorldbooks as (...args: unknown[]) => Promise<void>;
      let settled = false;
      const outcome = rebind('character.png', currentBindings, targetBindings)
        .finally(() => { settled = true; });
      await vi.advanceTimersByTimeAsync(500);
      expect(settled).toBe(false);
      expect(source.fetch).toHaveBeenCalledTimes((path === 'legacy' ? 1 : 0) + (host === 'stale-save' ? 1 : 0));
      await vi.advanceTimersByTimeAsync(500);
      await expect(outcome).resolves.toBeUndefined();
      expect(source.fetch).toHaveBeenCalledTimes((path === 'legacy' ? 1 : 0) + (host === 'stale-save' ? 2 : 1));
      expect(eventRemoveListener).toHaveBeenCalledWith('settings_updated', expect.any(Function));
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['legacy', 'apply'])('stops confirming %s bindings at the deadline although saves keep arriving', async (path) => {
    vi.useFakeTimers();
    // Saves keep landing without the bindings, as when another writer replaces
    // them, and every settings read outlasts the next save.
    const { eventOn, eventRemoveListener, emit } = tavernEvents();
    const saves = setInterval(() => emit('settings_updated'), 1_000);
    try {
      const currentBindings = { primary: 'Primary', additional: ['Existing'] };
      const source = ownerSource({
        fetch: vi.fn(() => new Promise((resolve) => {
          setTimeout(() => resolve(persistedSettingsResponse(currentBindings.additional)), 2_000);
        })),
        eventOn,
        eventRemoveListener,
        getCurrentCharacterId: vi.fn(() => 'character.png'),
        getCharWorldbookNames: vi.fn(() => currentBindings),
        setCurrentCharLorebooks: vi.fn(),
        SillyTavern: { getContext: () => ({ getRequestHeaders: () => ({}), saveSettingsDebounced: vi.fn() }) },
      });
      const bridge = createWorkshopTavernOwnerBridge(withRequiredOwnerCapabilities(source));
      const writers = path === 'apply' ? bridge.applyWorldbookWrites as Record<string, unknown> : bridge;
      const rebind = writers.rebindWorkshopCharacterWorldbooks as (...args: unknown[]) => Promise<void>;
      let settled = false;
      const outcome = rebind('character.png', currentBindings, {
        primary: 'Primary',
        additional: ['Existing', 'Managed'],
      }).catch((error: unknown) => error).finally(() => { settled = true; });

      await vi.advanceTimersByTimeAsync(HOST_READ_TIMEOUT_MS + 10_000);
      expect(settled).toBe(true);
      expect(diagnoseTavernHostFailure(await outcome)).toEqual({ reason: 'readback-mismatch' });
      expect(eventRemoveListener).toHaveBeenCalledWith('settings_updated', expect.any(Function));
    } finally {
      clearInterval(saves);
      vi.useRealTimers();
    }
  });

  it.each([
    'current character',
    'current bindings',
  ] as const)('rejects changed %s while reading persistent bindings', async (
    changedState,
  ) => {
    const currentBindings = { primary: 'Primary', additional: ['Existing'] };
    const targetBindings = {
      primary: 'Primary',
      additional: ['Existing', 'Managed'],
    };
    let currentCharacterId = 'character.png';
    let observedBindings = currentBindings;
    let resolveSettings!: (value: Readonly<{
      ok: true;
      json(): Promise<unknown>;
    }>) => void;
    const settings = new Promise<Readonly<{
      ok: true;
      json(): Promise<unknown>;
    }>>((resolve) => {
      resolveSettings = resolve;
    });
    const setCurrentCharLorebooks = vi.fn();
    const saveSettingsDebounced = vi.fn();
    const source = ownerSource({
      fetch: vi.fn(() => settings),
      getCurrentCharacterId: vi.fn(() => currentCharacterId),
      getCharWorldbookNames: vi.fn(() => observedBindings),
      setCurrentCharLorebooks,
      SillyTavern: {
        getContext: () => ({ getRequestHeaders: () => ({}), saveSettingsDebounced }),
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );
    const rebind = bridge.rebindWorkshopCharacterWorldbooks as (
      expectedCharacterId: string,
      expectedBindings: unknown,
      targetBindings: unknown,
    ) => Promise<void>;
    const outcome = expect(rebind(
      'character.png',
      currentBindings,
      targetBindings,
    )).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
    });
    await vi.waitFor(() => {
      expect(source.fetch).toHaveBeenCalledOnce();
    });

    if (changedState === 'current character') {
      currentCharacterId = 'other.png';
    } else {
      observedBindings = {
        primary: currentBindings.primary,
        additional: ['Changed while reading settings'],
      };
    }
    resolveSettings({
      ok: true,
      json: async () => ({
        settings: JSON.stringify({
          world_info_settings: {
            world_info: {
              charLore: [{
                name: 'character',
                extraBooks: currentBindings.additional,
              }],
            },
          },
        }),
        world_names: [],
      }),
    });

    await outcome;
    expect(setCurrentCharLorebooks).not.toHaveBeenCalled();
    expect(saveSettingsDebounced).not.toHaveBeenCalled();
  });

  it('captures native Regex execution gates and the active preset source', () => {
    const globalRegexes = [{
      id: 'global',
      scriptName: 'Global',
      substituteRegex: 2,
    }];
    const presetRegexes = [{
      id: 'preset',
      scriptName: 'Active preset',
      substituteRegex: 1,
    }];
    const readPresetExtensionField = vi.fn(() => presetRegexes);
    const legacyRegexReader = vi.fn(() => {
      throw new TypeError('The legacy JSR projection must not be used');
    });
    const getExtensionStatus = vi.fn(() => {
      throw new TypeError('Environment capture must not access the network');
    });
    const context = {
      characterId: 3,
      characters: {
        3: {
          avatar: 'current.png',
          data: { extensions: { regex_scripts: [] } },
        },
      },
      extensionSettings: {
        disabledExtensions: ['regex'],
        character_allowed_regex: ['current.png'],
        preset_allowed_regex: {
          textgenerationwebui: ['Another preset'],
        },
        regex: globalRegexes,
      },
      getPresetManager: () => ({
        apiId: 'textgenerationwebui',
        getSelectedPresetName: () => 'Actually active',
        readPresetExtensionField,
      }),
      getRequestHeaders: () => ({}),
    };
    const source = ownerSource({
      getTavernRegexes: legacyRegexReader,
      getExtensionStatus,
      SillyTavern: { getContext: () => context },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );

    expect((bridge.captureWorkshopRegexExecution as () => unknown)())
      .toEqual({
        extensionEnabled: false,
        characterAllowed: true,
        activePreset: {
          apiId: 'textgenerationwebui',
          name: 'Actually active',
          allowed: false,
        },
      });
    const capturedGlobal = (
      bridge.getWorkshopGlobalRegexes as () => readonly unknown[]
    )();
    const capturedPreset = (
      bridge.getWorkshopPresetRegexes as () => readonly unknown[]
    )();
    expect(capturedGlobal).toEqual(globalRegexes);
    expect(capturedGlobal).not.toBe(globalRegexes);
    expect(capturedPreset).toEqual(presetRegexes);
    expect(capturedPreset).not.toBe(presetRegexes);
    expect(readPresetExtensionField).toHaveBeenCalledWith({
      path: 'regex_scripts',
    });
    expect(legacyRegexReader).not.toHaveBeenCalled();
    expect(getExtensionStatus).not.toHaveBeenCalled();
    expect(bridge).not.toHaveProperty('getTavernRegexes');
    expect(bridge).not.toHaveProperty('getExtensionStatus');
  });

  it('accepts the SillyTavern 1.17 character refresh surface', () => {
    const getOneCharacter = vi.fn(async () => undefined);
    const selectCharacterById = vi.fn(async () => undefined);
    const reloadCurrentChat = vi.fn(async () => undefined);
    const source = ownerSource({
      SillyTavern: {
        getContext: () => ({
          getOneCharacter,
          selectCharacterById,
          reloadCurrentChat,
        }),
      },
    });

    expect(() => createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    )).not.toThrow();

    for (const missing of [
      'getOneCharacter',
      'selectCharacterById',
      'reloadCurrentChat',
    ] as const) {
      expect(() => createWorkshopTavernOwnerBridge(
        withRequiredOwnerCapabilities({
          ...(source as unknown as Record<string, unknown>),
          SillyTavern: {
            getContext: () => ({
              getOneCharacter,
              selectCharacterById,
              reloadCurrentChat,
              [missing]: undefined,
            }),
          },
        } as unknown as Window),
      )).toThrow(missing);
    }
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
    const writeExtensionField = vi.fn(() => {
      throw new TypeError('legacy writer must not be called');
    });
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
    const getOneCharacter = vi.fn(async (avatar: string) => {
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
    });
    const selectCharacterById = vi.fn(async (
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
    });
    const reloadCurrentChat = vi.fn(async () => {
      expect(persistenceEvents).toEqual([
        'merge',
        'readback',
        'refresh',
        'select',
      ]);
      persistenceEvents.push('reload');
      persistencePending = false;
    });
    const fetch = vi.fn(async (pathname: string, init: RequestInit) => {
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
    });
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

    expect(writeExtensionField).not.toHaveBeenCalled();
    expect(persistenceEvents).toEqual([
      'merge',
      'readback',
      'refresh',
      'select',
      'reload',
    ]);
    expect(getOneCharacter).toHaveBeenCalledOnce();
    expect(selectCharacterById).toHaveBeenCalledOnce();
    expect(reloadCurrentChat).toHaveBeenCalledOnce();
    expect(fetch.mock.calls.filter(([pathname]) => (
      pathname === '/api/characters/merge-attributes'
    ))).toHaveLength(1);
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
    expect(reloadCurrentChat).toHaveBeenCalledTimes(2);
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
    const fetch = vi.fn(async (pathname: string) => ({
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
    }));
    const source = ownerSource({
      fetch,
      getCharWorldbookNames: vi.fn(() => ({
        primary: 'Memory primary',
        additional: ['Memory additional'],
      })),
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
      const fetch = vi.fn();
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
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['request headers rejection', 'headers' as const, 'persistence was not confirmed'],
    ['pre-write read rejection', 'before-write' as const, 'persistence was not confirmed'],
    ['merge rejection', 'merge' as const, 'persistence was not confirmed'],
    ['readback rejection', 'readback' as const, 'persistence was not confirmed'],
    ['readback mismatch', 'readback-mismatch' as const, 'persistence was not confirmed'],
    ['invalid readback response', 'invalid-readback' as const, 'persistence was not confirmed'],
    ['malformed readback JSON', 'malformed-readback' as const, 'response JSON is invalid'],
    ['character refresh rejection', 'refresh' as const, 'Character refresh failed'],
    ['current character changed during refresh', 'identity' as const, 'Regex state was not synchronized'],
    ['editor refresh rejection', 'selection' as const, 'Character selection failed'],
    ['reload rejection', 'reload' as const, 'Chat reload failed'],
    ['current memory desynchronization', 'memory' as const, 'Regex state was not synchronized'],
    ['editor JSON desynchronization', 'json-data' as const, 'editor state was not synchronized'],
    ['editor desynchronization', 'editor' as const, 'editor state was not synchronized'],
  ])('fails closed for character persistence %s', async (
    _caseName,
    failure,
    expectedError,
  ) => {
    const rawRegexes = [{ id: 'managed', scriptName: 'Managed' }];
    let persistedRegexes = JSON.parse(JSON.stringify(rawRegexes)) as unknown[];
    let readCount = 0;
    const fetch = vi.fn(async (pathname: string, init: RequestInit) => {
      if (pathname === '/api/characters/merge-attributes') {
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
    });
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
    const getOneCharacter = vi.fn(async (avatar: string) => {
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
    });
    const selectCharacterById = vi.fn(async (
      characterId: number,
      options: Readonly<{ switchMenu: boolean }>,
    ) => {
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
    });
    const reloadCurrentChat = vi.fn(async () => {
      if (failure === 'reload') throw new Error('Chat reload failed');
    });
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
      expect(fetch.mock.calls.some(([path]) => path === '/api/characters/merge-attributes')).toBe(false);
      expect(getOneCharacter).not.toHaveBeenCalled();
      return;
    }
    await expect(mutationResult).rejects.not.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED',
    });

    expect(fetch.mock.calls.filter(([pathname]) => (
      pathname === '/api/characters/merge-attributes'
    ))).toHaveLength(1);
    if (
      [
        'merge',
        'readback',
        'readback-mismatch',
        'invalid-readback',
        'malformed-readback',
        'refresh',
        'identity',
        'memory',
        'selection',
      ].includes(failure)
    ) {
      expect(reloadCurrentChat).not.toHaveBeenCalled();
    } else {
      expect(reloadCurrentChat).toHaveBeenCalledOnce();
    }
    if (
      [
        'merge',
        'readback',
        'readback-mismatch',
        'invalid-readback',
        'malformed-readback',
      ].includes(failure)
    ) {
      expect(getOneCharacter).not.toHaveBeenCalled();
      expect(selectCharacterById).not.toHaveBeenCalled();
    }
    if (failure === 'identity') {
      expect(context.characterId).toBe(2);
    }
    if (failure === 'identity' || failure === 'memory') {
      expect(selectCharacterById).not.toHaveBeenCalled();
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
    const writeExtensionField = vi.fn(async (
      _characterId: string,
      _field: string,
      _value: unknown,
    ) => undefined);
    const replaceTavernRegexes = vi.fn();
    let persistedRegexes = JSON.parse(JSON.stringify(rawRegexes)) as unknown[];
    const fetch = vi.fn(async (pathname: string, init: RequestInit) => {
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
    });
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
    const getOneCharacter = vi.fn(async (avatar: string) => {
      expect(avatar).toBe('character.png');
      const characters = context.characters as Record<number, unknown>;
      const data = { extensions: { regex_scripts: structuredClone(persistedRegexes) } };
      characters[2] = {
        avatar: 'character.png',
        data,
        json_data: JSON.stringify({ data }),
      };
    });
    const selectCharacterById = vi.fn(async (
      characterId: number,
      options: Readonly<{ switchMenu: boolean }>,
    ) => {
      expect(characterId).toBe(2);
      expect(options).toEqual({ switchMenu: false });
      const selected = (context.characters as Record<number, {
        json_data: string;
      }>)[characterId]!;
      setCharacterEditorJsonData(selected.json_data);
    });
    const reloadCurrentChat = vi.fn(async () => undefined);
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

    expect(writeExtensionField).not.toHaveBeenCalled();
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
    expect(getOneCharacter).toHaveBeenCalledOnce();
    expect(selectCharacterById).toHaveBeenCalledOnce();
    expect(reloadCurrentChat).toHaveBeenCalledOnce();
    expect(replaceTavernRegexes).not.toHaveBeenCalled();
    expect(bridge).not.toHaveProperty('replaceTavernRegexes');
  });

  it('projects Worldbook entries from persisted settings when the list route is absent', async () => {
    const cachedWorldbook = vi.fn(() => {
      throw new TypeError('The cached JSR projection must not be used');
    });
    const persistedData = {
      entries: {
        later: persistedWorldbookEntry({
          uid: 2,
          displayIndex: 20,
          comment: 'Later',
        }),
        earlier: persistedWorldbookEntry({
          uid: 1,
          displayIndex: 10,
          comment: 'Earlier',
          substituteRegex: 2,
          extra: { daoyuanWorkshopComponentSelection: { schemaVersion: 1 } },
        }),
      },
    };
    const fetch = vi.fn(async (pathname: string) => {
      if (pathname === '/api/settings/get') {
        return {
          ok: true,
          json: async () => persistedTavernSettings(['Managed']),
        };
      }
      if (pathname === '/api/worldinfo/get') {
        return { ok: true, json: async () => persistedData };
      }
      return { ok: false };
    });
    const source = ownerSource({
      getWorldbookNames: vi.fn(() => []),
      getWorldbook: cachedWorldbook,
      fetch,
      SillyTavern: { getContext: () => ({}) },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );

    await expect((bridge.getWorldbookNames as () => Promise<unknown>)())
      .resolves.toEqual(['Managed']);
    const entries = await (
      bridge.getWorldbook as (name: string) => Promise<readonly unknown[]>
    )('Managed');
    expect(entries).toMatchObject([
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
        extra: {
          daoyuanWorkshopComponentSelection: { schemaVersion: 1 },
        },
      },
      { uid: 2, name: 'Later' },
    ]);
    expect(cachedWorldbook).not.toHaveBeenCalled();
    expect(fetch.mock.calls.map(([pathname]) => pathname)).toEqual([
      '/api/settings/get',
      '/api/settings/get',
      '/api/worldinfo/get',
    ]);
  });

  it.each([
    ['missing names', {
      settings: persistedTavernSettings([]).settings,
    }],
    ['non-string names', { ...persistedTavernSettings([]), world_names: [123] }],
    ['too many names', persistedTavernSettings(
      Array.from({ length: 16_385 }, (_, index) => `Worldbook ${index}`),
    )],
  ] as const)('rejects persisted settings with %s', async (_, responseData) => {
    const source = ownerSource({
      fetch: vi.fn(async () => ({
        ok: true,
        json: async () => responseData,
      })),
      SillyTavern: { getContext: () => ({}) },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );

    await expect((bridge.getWorldbookNames as () => Promise<unknown>)())
      .rejects.toThrow('settings persistence was not confirmed');
  });

  it('reads raw managed Worldbooks and rejects owner-boundary target races', async () => {
    const original = {
      entries: { 1: persistedWorldbookEntry({ content: 'captured' }) },
      hostOnly: { preserve: true },
    };
    let currentNames = ['Managed'];
    let currentData: unknown = original;
    const write = vi.fn();
    const eventRemoveListener = vi.fn();
    const source = ownerSource({
      eventOn: vi.fn(() => ({ stop })),
      getWorldbookNames: vi.fn(() => currentNames),
      createOrReplaceWorldbook: write,
      fetch: vi.fn(async (pathname: string) => ({
        ok: true,
        json: async () => pathname === '/api/settings/get'
          ? persistedTavernSettings(currentNames)
          : currentData,
      })),
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({}),
        }),
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source, { eventRemoveListener }),
    );
    const readSnapshot = bridge.readWorkshopWorldbookSnapshot as (
      name: string,
    ) => Promise<{
      status: 'present';
      raw: unknown;
      entries: readonly unknown[];
    }>;
    const replace = bridge.createOrReplaceWorldbook as (
      ...args: unknown[]
    ) => Promise<unknown>;

    const captured = await readSnapshot('Managed');
    expect(captured.raw).toEqual(original);
    expect(captured.raw).not.toBe(original);
    expect(captured.entries).toMatchObject([{ content: 'captured' }]);

    currentData = {
      entries: {
        1: persistedWorldbookEntry({ content: 'locally changed' }),
      },
      hostOnly: { preserve: true },
    };
    await expect(replace(
      'Managed',
      [{ uid: 1 }],
      { render: 'debounced' },
      captured.raw,
    )).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
    });

    currentNames = [];
    expect(await readSnapshot('Managed')).toEqual({ status: 'absent' });
    currentNames = ['Managed', 'Managed'];
    await expect(readSnapshot('Managed')).rejects.toThrow(TypeError);
    currentNames = ['Managed'];
    await expect(replace(
      'Managed',
      [{ uid: 1 }],
      { render: 'debounced' },
      null,
    )).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
    });
    expect(write).not.toHaveBeenCalled();
    expect(eventRemoveListener).toHaveBeenCalledTimes(2);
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
    let names = ['Managed'];
    let persisted: unknown = target;
    const requests: string[] = [];
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const write = vi.fn(async (name: string) => {
      names = ['Managed'];
      persisted = target;
      listeners.get('worldinfo_updated')?.(name, target);
    });
    const adapter = legacyOwnerAdapter(createWorkshopTavernOwnerBridge(withRequiredOwnerCapabilities(ownerSource({
      eventOn: vi.fn((event: string, listener: (...args: unknown[]) => void) => listeners.set(event, listener)),
      createOrReplaceWorldbook: write,
      fetch: vi.fn(async (pathname: string) => {
        requests.push(pathname);
        const body = pathname === '/api/settings/get' ? persistedTavernSettings(names) : persisted;
        return {
          ok: true,
          json: async () => (foreign ? runInNewContext(`(${JSON.stringify(body)})`) as unknown : body),
        };
      }),
      SillyTavern: { getContext: () => ({}) },
    }), { eventRemoveListener: vi.fn((event: string) => listeners.delete(event)) })));
    const { entries } = await adapter.readWorldbook('Managed');
    persisted = before;
    const expected = exists ? await adapter.readWorldbook('Managed') : null;
    if (!exists) names = [];
    // A change after preflight must still be seen by the owner's one read.
    if (race === 'content') persisted = { ...before, hostOnly: { keep: true }, entries: { 1: persistedWorldbookEntry({ content: 'changed' }) } };
    if (race === 'unknown-field') persisted = { ...before, hostOnly: { keep: false } };
    if (race === 'duplicate') names = ['Managed', 'Managed'];
    if (race === 'absent') names = [];
    requests.length = 0;

    const outcome = adapter.replaceWorldbook('Managed', expected, entries);
    if (written) await expect(outcome).resolves.toBeUndefined();
    else if (race === 'duplicate') await expect(outcome).rejects.toMatchObject({ submission: 'not-submitted' });
    else await expect(outcome).rejects.toThrow(WorkshopTavernMutationConflictError);
    expect(write).toHaveBeenCalledTimes(written ? 1 : 0);
    // Index and content are each read once before the write; durable
    // confirmation then rereads only the saved content.
    expect(requests.filter((pathname) => pathname === '/api/settings/get')).toHaveLength(reads.settings);
    expect(requests.filter((pathname) => pathname === '/api/worldinfo/get')).toHaveLength(reads.worldbook);
    if (written) expect(requests.at(-1)).toBe('/api/worldinfo/get');
  });

  it('bounds the one pre-write read and reports its expiry as not submitted', async () => {
    vi.useFakeTimers();
    try {
      const write = vi.fn();
      const adapter = legacyOwnerAdapter(createWorkshopTavernOwnerBridge(withRequiredOwnerCapabilities(ownerSource({
        createOrReplaceWorldbook: write,
        fetch: vi.fn(() => new Promise<never>(() => undefined)),
        SillyTavern: { getContext: () => ({}) },
      }))));
      const outcome = adapter.replaceWorldbook('Managed', null, []).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(30_000);

      expect(await outcome).toMatchObject({
        submission: 'not-submitted',
        diagnostic: { stage: 'apply-write', field: 'worldbook-entry', reason: 'host-operation-timeout' },
        cause: { cause: { hostOperation: 'readWorkshopWorldbookSnapshot', worldbookName: 'Managed', timeoutMs: 30_000 } },
      });
      expect(write).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels an expired pre-write read so a late index starts no Worldbook request', async () => {
    vi.useFakeTimers();
    try {
      const write = vi.fn();
      const requests: { pathname: string; signal: AbortSignal | undefined }[] = [];
      let answerSettings!: () => void;
      const fetch = vi.fn((pathname: string, init?: RequestInit) => {
        requests.push({ pathname, signal: init?.signal ?? undefined });
        if (pathname !== '/api/settings/get') return new Promise<never>(() => undefined);
        // The index arrives only after the caller's deadline, unless the read was cancelled.
        return new Promise<unknown>((resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true });
          answerSettings = () => resolve({ ok: true, json: async () => ({ world_names: ['Managed'] }) });
        });
      });
      const adapter = legacyOwnerAdapter(createWorkshopTavernOwnerBridge(withRequiredOwnerCapabilities(ownerSource({
        createOrReplaceWorldbook: write,
        fetch,
        SillyTavern: { getContext: () => ({ getRequestHeaders: () => ({}) }) },
      }))));
      const outcome = adapter.replaceWorldbook('Managed', null, []).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(HOST_READ_TIMEOUT_MS);
      expect(await outcome).toMatchObject({ submission: 'not-submitted' });
      expect(requests).toEqual([{ pathname: '/api/settings/get', signal: expect.objectContaining({ aborted: true }) }]);

      answerSettings();
      await vi.advanceTimersByTimeAsync(HOST_READ_TIMEOUT_MS);
      expect(requests.map(({ pathname }) => pathname)).toEqual(['/api/settings/get']);
      expect(write).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails an unconfirmed Worldbook save at the write deadline and stops observing it', async () => {
    vi.useFakeTimers();
    try {
      const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
      const source = withRequiredOwnerCapabilities(ownerSource({
        createOrReplaceWorldbook: vi.fn(async () => true),
        fetch: vi.fn(async (pathname: string) => ({
          ok: true,
          json: async () => pathname === '/api/settings/get' ? { world_names: [] } : { entries: {} },
        })),
        SillyTavern: { getContext: () => ({ getRequestHeaders: () => ({}) }) },
        eventOn: (event: string, listener: (...args: unknown[]) => void) => {
          listeners.set(event, (listeners.get(event) ?? new Set()).add(listener));
        },
        eventRemoveListener: (event: string, listener: (...args: unknown[]) => void) => {
          listeners.get(event)?.delete(listener);
        },
      }));
      const adapter = legacyOwnerAdapter(createWorkshopTavernOwnerBridge(source));
      const outcome = adapter.replaceWorldbook('Managed', null, []).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(0);
      expect(listeners.get('worldinfo_updated')?.size).toBe(1);

      // SillyTavern never announces the save, so its outcome stays unknown.
      await vi.advanceTimersByTimeAsync(HOST_WRITE_TIMEOUT_MS);
      expect(await outcome).toMatchObject({
        submission: 'unknown',
        cause: { reason: 'host-operation-timeout', timeoutMs: HOST_WRITE_TIMEOUT_MS },
      });
      expect(listeners.get('worldinfo_updated')?.size ?? 0).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['replace', 'enabled'].flatMap(mutation => ['http', 'network', 'json'].map(failure => ({ mutation, failure }))))(
    'preserves $failure failures before the owner submits a Worldbook $mutation', async ({ mutation, failure }) => {
      const original = new Error(`Original ${failure} failure`);
      const write = vi.fn();
      const saveWorldInfo = vi.fn();
      const source = withRequiredOwnerCapabilities(ownerSource({
        createOrReplaceWorldbook: write,
        fetch: vi.fn(async () => {
          // The owner's single pre-write read fails, before its actual write starts.
          if (failure === 'network') throw original;
          return failure === 'http'
            ? { ok: false, status: 503 }
            : { ok: true, json: async () => { throw original; } };
        }),
        SillyTavern: { getContext: () => ({ saveWorldInfo, reloadWorldInfoEditor: vi.fn() }) },
      }));
      const adapter = legacyOwnerAdapter(createWorkshopTavernOwnerBridge(source));
      const error: unknown = await (mutation === 'replace'
        ? adapter.replaceWorldbook('Managed', null, [])
        : adapter.setWorldbookEntriesEnabled('Primary', [{ uid: 4, expectedEnabled: true, enabled: false }]))
        .catch((cause: unknown) => cause);
      const reason = failure === 'http' ? 'host-http-error' : failure === 'network' ? 'host-request-failed' : 'host-json-invalid';
      expect(error).toMatchObject({
        submission: 'not-submitted',
        diagnostic: { stage: 'apply-write', field: 'worldbook-entry', reason },
        cause: {
          code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED',
          cause: { reason, ...(failure === 'http' ? { providerStatus: 503 } : { cause: original }) },
        },
      });
      expect(write).not.toHaveBeenCalled();
      expect(saveWorldInfo).not.toHaveBeenCalled();
    },
  );

  it('rejects ambiguous raw Regex identities and stale merge locators before writing', async () => {
    const writeExtensionField = vi.fn();
    const rawRegexes = [
      { id: 'duplicate', scriptName: 'First' },
      { id: 'duplicate', scriptName: 'Second' },
    ];
    const source = ownerSource({
      fetch: vi.fn(),
      replaceTavernRegexes: vi.fn(),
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
    expect(writeExtensionField).not.toHaveBeenCalled();
    expect(source.fetch).not.toHaveBeenCalled();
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
    const writeExtensionField = vi.fn(async () => undefined);
    const source = ownerSource({
      fetch: vi.fn(),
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
    expect(writeExtensionField).not.toHaveBeenCalled();
    expect(source.fetch).not.toHaveBeenCalled();
  });

  it.each([true, false])('writes a first Regex when the collection is absent (json_data=%s)', async (withJsonData) => {
    const writeExtensionField = vi.fn(async (
      _characterId: string,
      _field: string,
      _value: unknown,
    ) => undefined);
    let persistedRegexes: unknown[] = [];
    const fetch = vi.fn(async (pathname: string, init: RequestInit) => {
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
    });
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
    const getOneCharacter = vi.fn(async (avatar: string) => {
      expect(avatar).toBe('character.png');
      const data = {
        extensions: { regex_scripts: structuredClone(persistedRegexes) },
      };
      (context.characters as Record<number, unknown>)[3] = {
        avatar: 'character.png',
        data,
        ...(withJsonData ? { json_data: JSON.stringify({ data }) } : {}),
      };
    });
    const selectCharacterById = vi.fn(async (
      characterId: number,
      options: Readonly<{ switchMenu: boolean }>,
    ) => {
      expect(characterId).toBe(3);
      expect(options).toEqual({ switchMenu: false });
      if (withJsonData) {
        const selected = (context.characters as Record<number, { json_data: string }>)[characterId]!;
        setCharacterEditorJsonData(selected.json_data);
      }
    });
    const reloadCurrentChat = vi.fn(async () => undefined);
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
    expect(writeExtensionField).not.toHaveBeenCalled();
    expect(persistedRegexes).toEqual([{
      id: 'first-install',
      scriptName: 'First install',
      disabled: false,
    }]);
    expect(getOneCharacter).toHaveBeenCalledOnce();
    expect(selectCharacterById).toHaveBeenCalledOnce();
    expect(reloadCurrentChat).toHaveBeenCalledOnce();
    await expect((
      bridge.captureWorkshopCharacterRegexes as () => Promise<{
        rawRegexes: unknown[];
      }>
    )()).resolves.toMatchObject({ rawRegexes: persistedRegexes });
  });

  it('classifies character record admission failures for support diagnostics', async () => {
    const fetch = vi.fn(async () => ({ ok: true }));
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
    expect(fetch).not.toHaveBeenCalled();
  });

  it('classifies missing character refresh capabilities before writing', async () => {
    const fetch = vi.fn(async (pathname: string) => {
      expect(pathname).toBe('/api/characters/get');
      return {
        ok: true,
        json: async () => ({ data: { extensions: { regex_scripts: [] } } }),
      };
    });
    const context: Record<string, unknown> = {
      characterId: 3,
      characters: {
        3: {
          avatar: 'character.png',
          data: { extensions: {} },
        },
      },
      getRequestHeaders: () => ({}),
      selectCharacterById: vi.fn(async () => undefined),
      reloadCurrentChat: vi.fn(async () => undefined),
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
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each(['legacy', 'apply'])('switches only selected raw Worldbook entries through %s writers', async (path) => {
    const currentData = {
      entries: {
        alpha: {
          uid: 1,
          disable: false,
          content: 'unrelated',
          unknown: { order: ['a', 'b'] },
        },
        primary: {
          uid: 7,
          disable: false,
          content: 'target',
          unknown: { nested: true },
        },
        omega: { uid: 9, disable: true, hostOnly: 42 },
      },
      hostMetadata: { preserve: ['all', 'of', 'this'] },
    };
    const before = structuredClone(currentData);
    let persistedData: unknown = currentData;
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const eventRemoveListener = vi.fn();
    const eventOn = vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, listener);
    });
    const saveWorldInfo = vi.fn(async (name: string, data: unknown) => {
      persistedData = data;
      listeners.get('worldinfo_updated')?.(name, data);
    });
    const reloadWorldInfoEditor = vi.fn(() => new Promise<never>(() => {}));
    const source = ownerSource({
      eventOn,
      replaceTavernRegexes: vi.fn(),
      fetch: vi.fn(async (pathname: string) => ({
        ok: true,
        json: async () => pathname === '/api/settings/get'
          ? persistedTavernSettings(['Primary'])
          : persistedData,
      })),
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({ 'X-CSRF-Token': 'test' }),
          loadWorldInfo: vi.fn(async () => currentData),
          saveWorldInfo,
          reloadWorldInfoEditor,
        }),
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source, { eventRemoveListener }),
    );

    const writers = path === 'apply' ? bridge.applyWorldbookWrites as Record<string, unknown> : bridge;
    await (
      writers.setWorkshopWorldbookEntriesEnabled as (
        name: string,
        changes: unknown,
        rawFingerprint?: string,
      ) => Promise<void>
    )('Primary', [{ uid: 7, expectedEnabled: true, enabled: false }], JSON.stringify(currentData));

    expect(saveWorldInfo).toHaveBeenCalledOnce();
    const [, written] = saveWorldInfo.mock.calls[0] ?? [];
    expect(currentData).toEqual(before);
    expect(written).toEqual({
      ...before,
      entries: {
        ...before.entries,
        primary: { ...before.entries.primary, disable: true },
      },
    });
    expect(Object.keys((written as typeof currentData).entries))
      .toEqual(Object.keys(before.entries));
    expect(reloadWorldInfoEditor).toHaveBeenCalledWith('Primary');
    // The precheck proves the index entry once; the durable readback rereads content.
    expect(vi.mocked(source.fetch).mock.calls.map(([pathname]) => pathname)).toEqual(path === 'legacy' ? [
      '/api/settings/get',
      '/api/worldinfo/get',
      '/api/worldinfo/get',
    ] : []);
    expect(eventRemoveListener).toHaveBeenCalledOnce();
  });

  it('rejects duplicate Worldbook UIDs and stale enabled state before saving', async () => {
    let currentData: {
      entries: Record<string, { uid: number; disable: boolean }>;
    } | null = {
      entries: {
        one: { uid: 4, disable: false },
        duplicate: { uid: 4, disable: true },
      },
    };
    const saveWorldInfo = vi.fn();
    const source = ownerSource({
      fetch: vi.fn(async (pathname: string) => ({
        ok: true,
        json: async () => pathname === '/api/settings/get'
          ? persistedTavernSettings(currentData === null ? [] : ['Primary'])
          : currentData,
      })),
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({}),
          loadWorldInfo: vi.fn(async () => currentData),
          saveWorldInfo,
          reloadWorldInfoEditor: vi.fn(),
        }),
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );
    const setEnabled = bridge.setWorkshopWorldbookEntriesEnabled as (
      name: string,
      changes: unknown,
    ) => Promise<void>;

    await expect(setEnabled('Primary', [{
      uid: 4,
      expectedEnabled: true,
      enabled: false,
    }])).rejects.toThrow('Worldbook target changed');
    currentData = { entries: { one: { uid: 4, disable: false } } };
    await expect(setEnabled('Primary', [{
      uid: 4,
      expectedEnabled: false,
      enabled: false,
    }])).rejects.toThrow('Worldbook state changed');
    currentData = null;
    await expect(setEnabled('Primary', [{
      uid: 4,
      expectedEnabled: true,
      enabled: false,
    }])).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
    });
    expect(saveWorldInfo).not.toHaveBeenCalled();
  });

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
    const persistedData = {
      entries: { 1: persistedWorldbookEntry(groupFields) },
    };
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const eventOn = vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, listener);
    });
    const eventRemoveListener = vi.fn((event: string) => {
      listeners.delete(event);
    });
    const write = vi.fn(async () => false);
    const source = ownerSource({
      eventOn,
      getWorldbookNames: vi.fn(() => ['Primary']),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: write,
      fetch: vi.fn(async (pathname: string) => ({
        ok: true,
        json: async () => pathname === '/api/settings/get'
          ? persistedTavernSettings(['Primary'])
          : persistedData,
      })),
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({ 'X-CSRF-Token': 'test' }),
        }),
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source, { eventRemoveListener }),
    );
    let settled = false;

    const pending = (
      bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>
    )(
      'Primary',
      [projectedWorldbookEntry(groupFields)],
      { render: 'debounced' },
      persistedData,
    ).then((result) => {
      settled = true;
      return result;
    });
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    const readsBeforeCommit = vi.mocked(source.fetch).mock.calls.length;
    listeners.get('worldinfo_updated')?.('Other', {});
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(source.fetch).toHaveBeenCalledTimes(readsBeforeCommit);

    listeners.get('worldinfo_updated')?.('Primary', persistedData);
    await expect(pending).resolves.toBe(false);
    expect(vi.mocked(source.fetch).mock.calls.slice(readsBeforeCommit).map(([pathname]) => pathname))
      .toEqual(['/api/worldinfo/get']);
    expect(eventRemoveListener).toHaveBeenCalledOnce();
    expect(listeners.has('worldinfo_updated')).toBe(false);
  });

  it.each([
    [true, 1],
    [1, 1],
    [3, 3],
  ] as const)('keeps persisted recursion delay %s at level %s through a Workshop rewrite', async (
    delayUntilRecursion,
    level,
  ) => {
    const before = {
      entries: { 1: persistedWorldbookEntry({ delayUntilRecursion }) },
    };
    let backendData: unknown = before;
    const listeners = new Map<string, (...args: unknown[]) => void>();
    // JS-Slash-Runner's writer persists `recursion.delay_until ?? false`.
    const write = vi.fn(async (_name: string, entries: readonly Readonly<{
      recursion: Readonly<{ delay_until: number | null }>;
    }>[]) => {
      backendData = {
        entries: {
          1: persistedWorldbookEntry({
            delayUntilRecursion: entries[0]?.recursion.delay_until ?? false,
          }),
        },
      };
      return false;
    });
    const source = ownerSource({
      eventOn: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
        listeners.set(event, listener);
      }),
      getWorldbookNames: vi.fn(() => ['Primary']),
      createOrReplaceWorldbook: write,
      fetch: vi.fn(async (pathname: string) => ({
        ok: true,
        json: async () => pathname === '/api/settings/get'
          ? persistedTavernSettings(['Primary'])
          : backendData,
      })),
      SillyTavern: { getContext: () => ({}) },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source, {
        eventRemoveListener: vi.fn((event: string) => {
          listeners.delete(event);
        }),
      }),
    );
    const read = bridge.getWorldbook as (name: string) => Promise<readonly unknown[]>;

    const captured = await read('Primary');
    expect(captured).toMatchObject([{ recursion: { delay_until: level } }]);
    const pending = (
      bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>
    )('Primary', captured, { render: 'debounced' }, before);
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    listeners.get('worldinfo_updated')?.('Primary', backendData);

    await expect(pending).resolves.toBe(false);
    expect(backendData).toMatchObject({
      entries: { 1: { delayUntilRecursion: level } },
    });
    expect(await read('Primary')).toEqual(captured);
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
    let backendData: unknown = before;
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const eventRemoveListener = vi.fn((event: string) => {
      listeners.delete(event);
    });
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
    const write = vi.fn(async (_name: string, entries: readonly HelperEntry[]) => {
      backendData = { entries: { 1: toHelperRaw(entries[0]!) } };
      return false;
    });
    const source = ownerSource({
      eventOn: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
        listeners.set(event, listener);
      }),
      getWorldbookNames: vi.fn(() => ['Primary']),
      createOrReplaceWorldbook: write,
      fetch: vi.fn(async (pathname: string) => ({
        ok: true,
        json: async () => pathname === '/api/settings/get'
          ? persistedTavernSettings(['Primary'])
          : backendData,
      })),
      SillyTavern: { getContext: () => ({}) },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source, { eventRemoveListener }),
    );
    const projected = projectedWorldbookEntry({ content: 'target' }) as Readonly<{
      content: string;
      strategy: Readonly<Record<string, unknown>>;
    }>;
    const target = {
      ...projected,
      strategy: {
        ...projected.strategy,
        type,
        keys_secondary: { logic: 'and_any', keys: ['secondary'] },
      },
    };
    const writers = path === 'apply' ? bridge.applyWorldbookWrites as Record<string, unknown> : bridge;
    let settled = false;

    const pending = (
      writers.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>
    )('Primary', [target], { render: 'debounced' }, before).then((result) => {
      settled = true;
      return result;
    });
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    // The submitted entry keeps its secondary keys; only the comparison is normalized.
    expect(write.mock.calls[0]?.[1]).toEqual([target]);

    // Genuinely different content or another book still confirms nothing.
    listeners.get('worldinfo_updated')?.('Primary', {
      entries: { 1: toHelperRaw({ ...target, content: 'stale' }) },
    });
    listeners.get('worldinfo_updated')?.('Other', backendData);
    await Promise.resolve();
    expect(settled).toBe(false);

    listeners.get('worldinfo_updated')?.('Primary', backendData);
    await expect(pending).resolves.toBe(false);
    expect(eventRemoveListener).toHaveBeenCalledOnce();
    const persisted = await (bridge.getWorldbook as (name: string) => Promise<readonly unknown[]>)('Primary');
    expect(persisted).toMatchObject([{
      strategy: { type, keys_secondary: { keys: type === 'selective' ? ['secondary'] : [] } },
    }]);
  });

  it('waits through the real debounced Worldbook save ordering', async () => {
    const before = {
      entries: { 1: persistedWorldbookEntry({ content: 'before' }) },
    };
    const target = {
      entries: { 1: persistedWorldbookEntry({ content: 'target' }) },
    };
    let backendData = before;
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const eventRemoveListener = vi.fn((event: string) => {
      listeners.delete(event);
    });
    const write = vi.fn(async () => false);
    const source = ownerSource({
      eventOn: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
        listeners.set(event, listener);
      }),
      getWorldbookNames: vi.fn(() => ['Primary']),
      createOrReplaceWorldbook: write,
      fetch: vi.fn(async (pathname: string) => ({
        ok: true,
        json: async () => pathname === '/api/settings/get'
          ? persistedTavernSettings(['Primary'])
          : backendData,
      })),
      SillyTavern: { getContext: () => ({}) },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source, { eventRemoveListener }),
    );
    let settled = false;

    const pending = (
      bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>
    )(
      'Primary',
      [projectedWorldbookEntry({ content: 'target' })],
      { render: 'debounced' },
      before,
    ).then((result) => {
      settled = true;
      return result;
    });
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    const readsBeforeCommit = vi.mocked(source.fetch).mock.calls.length;
    await Promise.resolve();
    expect(settled).toBe(false);

    backendData = target;
    listeners.get('worldinfo_updated')?.('Primary', target);
    await expect(pending).resolves.toBe(false);
    expect(source.fetch).toHaveBeenCalledTimes(readsBeforeCommit + 1);
    expect(eventRemoveListener).toHaveBeenCalledOnce();
  });

  it.each(['legacy', 'apply'])('ignores early and stale same-name events through %s writers', async (path) => {
    const createdData = { entries: {} };
    const staleData = {
      entries: { 1: persistedWorldbookEntry({ content: 'stale' }) },
    };
    const targetData = {
      entries: { 1: persistedWorldbookEntry({ content: 'target' }) },
    };
    const backendData = targetData;
    const readPersisted = vi.fn(async (pathname: string) => {
      const responseData = pathname === '/api/settings/get'
        ? persistedTavernSettings(['Managed'])
        : backendData;
      return {
        ok: true,
        json: async () => responseData,
      };
    });
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const eventOn = vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, listener);
    });
    const eventRemoveListener = vi.fn((event: string) => {
      listeners.delete(event);
    });
    const write = vi.fn(async () => {
      listeners.get('worldinfo_updated')?.('Managed', createdData);
      return true;
    });
    const source = ownerSource({
      eventOn,
      getWorldbookNames: vi.fn(() => ['Managed']),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: write,
      fetch: readPersisted,
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({}),
        }),
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source, { eventRemoveListener }),
    );
    let settled = false;

    const writers = path === 'apply' ? bridge.applyWorldbookWrites as Record<string, unknown> : bridge;
    const pending = (
      writers.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>
    )(
      'Managed',
      [projectedWorldbookEntry({ content: 'target' })],
      { render: 'debounced' },
      targetData,
    ).then((result) => {
      settled = true;
      return result;
    });
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    const readsBeforeCommit = readPersisted.mock.calls.length;
    expect(settled).toBe(false);

    listeners.get('worldinfo_updated')?.('Managed', staleData);
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(readPersisted).toHaveBeenCalledTimes(readsBeforeCommit);

    listeners.get('worldinfo_updated')?.('Managed', targetData);
    await expect(pending).resolves.toBe(true);
    expect(readPersisted).toHaveBeenCalledTimes(readsBeforeCommit + (path === 'legacy' ? 1 : 0));
    if (path === 'apply') expect(readPersisted).not.toHaveBeenCalled();
    expect(eventRemoveListener).toHaveBeenCalledOnce();
  });

  it('fails closed when the persisted Worldbook cannot be read back', async () => {
    const persistedData = { entries: { 1: persistedWorldbookEntry() } };
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const eventOn = vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, listener);
    });
    const eventRemoveListener = vi.fn((event: string) => {
      listeners.delete(event);
    });
    const write = vi.fn(async () => false);
    let worldbookReadCount = 0;
    const source = ownerSource({
      eventOn,
      getWorldbookNames: vi.fn(() => ['Primary']),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: write,
      fetch: vi.fn(async (pathname: string) => {
        if (pathname === '/api/settings/get') {
          return {
            ok: true,
            json: async () => persistedTavernSettings(['Primary']),
          };
        }
        worldbookReadCount += 1;
        return worldbookReadCount === 1
          ? { ok: true, json: async () => persistedData }
          : { ok: false };
      }),
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({}),
        }),
      },
    });
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source, { eventRemoveListener }),
    );

    const pending = (
      bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>
    )(
      'Primary',
      [projectedWorldbookEntry()],
      { render: 'debounced' },
      persistedData,
    );
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    listeners.get('worldinfo_updated')?.('Primary', persistedData);
    await expect(pending).rejects.toThrow(
      'Worldbook persistence read failed',
    );
    expect(write).toHaveBeenCalledOnce();
    expect(worldbookReadCount).toBe(2);
    expect(eventRemoveListener).toHaveBeenCalledOnce();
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
    const listeners = new Map<string, (...args: unknown[]) => unknown>();
    const source = withRequiredOwnerCapabilities(ownerSource({
      eventOn: (event: string, listener: (...args: unknown[]) => unknown) => listeners.set(event, listener),
      eventRemoveListener: (event: string) => listeners.delete(event),
      SillyTavern: { getContext: () => ({ getRequestHeaders: () => ({}) }) },
    }));
    const bridge = createWorkshopTavernOwnerBridge(source);
    const started: unknown[][] = [];
    let finishPreparation: () => void = () => undefined;
    const start = (
      bridge.onGenerationStart as (
        listener: (type: string, dryRun: boolean, generating: boolean) => Promise<void>,
      ) => { stop(): void }
    )((type, dryRun, generating) => {
      started.push([type, dryRun, generating]);
      return new Promise((resolve) => {
        finishPreparation = resolve;
      });
    });
    let ended = 0;
    const end = (bridge.onGenerationEnd as (listener: () => void) => { stop(): void })(() => {
      ended += 1;
    });
    const activated: unknown[] = [];
    const activation = (bridge.onWorldInfoActivated as (
      listener: (entries: unknown) => void,
    ) => { stop(): void })((entries) => { activated.push(entries); });
    const accepted = [{ world: 'Managed', uid: 1, content: 'Character lore' }];
    listeners.get('world_info_activated')?.(accepted);
    expect(activated).toEqual([accepted]);

    let hostResumed = false;
    const hostWait = Promise.resolve(
      listeners.get('GENERATION_AFTER_COMMANDS')?.('normal', {}, false),
    ).then(() => {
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
    void listeners.get('GENERATION_AFTER_COMMANDS')?.('swipe', {}, true);
    delete document.body.dataset.generating;
    expect(started).toEqual([['normal', false, false], ['swipe', true, true]]);

    listeners.get('generation_ended')?.(3);
    listeners.get('generation_stopped')?.();
    expect(ended).toBe(2);
    start.stop();
    end.stop();
    activation.stop();
    expect([...listeners.keys()]).toEqual([]);
  });

  it('reads the current character Regex scope and owns one scan-only prompt', () => {
    const regexScripts = [{ id: 'pool', replaceString: 'template', placement: [5] }];
    const extensionPrompts: Record<string, unknown> = { other: { value: 'kept' } };
    const setExtensionPrompt = vi.fn((key: string, value: string) => {
      extensionPrompts[key] = { value };
    });
    let characterId: number | undefined = 2;
    const context = {
      get characterId() {
        return characterId;
      },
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
      setExtensionPrompt,
      getRequestHeaders: () => ({}),
    };
    const bridge = createWorkshopTavernOwnerBridge(withRequiredOwnerCapabilities(ownerSource({
      SillyTavern: { getContext: () => context },
    })));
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
    expect(setExtensionPrompt).toHaveBeenCalledWith(
      'daoyuan-workshop-character-pool-scan',
      '甲\n乙',
      -1,
      0,
      true,
    );
    setScanInput(null);
    expect(extensionPrompts).toEqual({ other: { value: 'kept' } });
    expect(() => setScanInput('')).toThrow('scan input');
  });
});

describe('Workshop Tavern owner bridge host lookup', () => {
  function worldbookFetch(names: () => readonly string[], book: () => unknown) {
    return vi.fn(async (pathname: string) => ({
      ok: true,
      json: async () => (pathname === '/api/settings/get' ? persistedTavernSettings(names()) : book()),
    }));
  }

  it('looks each Helper function up when its bridge operation runs', async () => {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    let names: readonly string[] = [];
    const persisted = { entries: {} };
    const source = withRequiredOwnerCapabilities(ownerSource({
      getCurrentCharacterId: vi.fn(() => 'first.png'),
      getCurrentCharacterName: vi.fn(() => 'First'),
      eventOn: vi.fn((event: string, listener: (...args: unknown[]) => void) => listeners.set(event, listener)),
      createOrReplaceWorldbook: vi.fn(),
      fetch: worldbookFetch(() => names, () => persisted),
      SillyTavern: { getContext: () => ({}) },
    }));
    const bridge = createWorkshopTavernOwnerBridge(source);
    const replacedWriter = vi.fn(async (name: string) => {
      names = [name];
      listeners.get('worldinfo_updated')?.(name, persisted);
    });
    Object.assign(source, {
      getCurrentCharacterId: () => 'second.png',
      getCurrentCharacterName: () => 'Second',
      createOrReplaceWorldbook: replacedWriter,
    });

    expect((bridge.getCurrentCharacterId as () => unknown)()).toBe('second.png');
    expect((bridge.getCurrentCharacterName as () => unknown)()).toBe('Second');
    await (bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>)('Managed', [], {}, null);
    expect(replacedWriter).toHaveBeenCalledWith('Managed', [], {});
  });

  it('reports a Worldbook writer that disappeared after bridge creation as not submitted', async () => {
    const source = withRequiredOwnerCapabilities(ownerSource({
      createOrReplaceWorldbook: vi.fn(),
      fetch: worldbookFetch(() => [], () => ({ entries: {} })),
      SillyTavern: { getContext: () => ({}) },
    }));
    const bridge = createWorkshopTavernOwnerBridge(source);
    delete (source as unknown as Record<string, unknown>).createOrReplaceWorldbook;

    const failure = await (bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>)(
      'Managed', [], {}, null,
    ).catch((error: unknown) => error);
    expect(failure).toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED',
      cause: { reason: 'host-capability-unavailable' },
    });
  });

  it('reports a native Worldbook save that disappeared after its probe as not submitted', async () => {
    let saveAvailable = true;
    const saveWorldInfo = vi.fn();
    const book = { entries: { primary: { uid: 7, disable: false } } };
    const source = withRequiredOwnerCapabilities(ownerSource({
      fetch: worldbookFetch(() => ['Primary'], () => book),
      SillyTavern: {
        getContext: () => {
          const context = {
            reloadWorldInfoEditor: vi.fn(),
            ...(saveAvailable ? { saveWorldInfo } : {}),
          };
          // The probe passes; the write that follows finds no writer.
          saveAvailable = false;
          return context;
        },
      },
    }));
    const bridge = createWorkshopTavernOwnerBridge(source);
    saveAvailable = true;

    const failure = await (bridge.setWorkshopWorldbookEntriesEnabled as (
      name: string,
      changes: unknown,
    ) => Promise<void>)('Primary', [{ uid: 7, expectedEnabled: true, enabled: false }])
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED',
      cause: { reason: 'host-capability-unavailable' },
    });
    expect(saveWorldInfo).not.toHaveBeenCalled();
  });

  it('classifies a settings save that disappeared before a rebind as an unavailable capability', async () => {
    let saveAvailable = true;
    const bindings = { primary: 'Primary', additional: ['Existing'] };
    const setCurrentCharLorebooks = vi.fn();
    const source = withRequiredOwnerCapabilities(ownerSource({
      getCurrentCharacterId: vi.fn(() => 'character.png'),
      getCharWorldbookNames: vi.fn(() => bindings),
      setCurrentCharLorebooks,
      fetch: vi.fn(async () => ({
        ok: true,
        json: async () => persistedTavernSettings([], [{ name: 'character', extraBooks: bindings.additional }]),
      })),
      SillyTavern: {
        getContext: () => ({ saveSettingsDebounced: saveAvailable ? vi.fn() : undefined }),
      },
    }));
    const bridge = createWorkshopTavernOwnerBridge(source);
    saveAvailable = false;

    const failure = await (bridge.rebindWorkshopCharacterWorldbooks as (
      ...args: unknown[]
    ) => Promise<void>)('character.png', bindings, { primary: 'Primary', additional: ['Existing', 'Managed'] })
      .catch((error: unknown) => error);
    expect(setCurrentCharLorebooks).toHaveBeenCalledOnce();
    expect(failure).toMatchObject({ message: 'Tavern saveSettingsDebounced is unavailable' });
    expect(diagnoseTavernHostFailure(failure)).toEqual({ reason: 'host-capability-unavailable' });
  });
});
