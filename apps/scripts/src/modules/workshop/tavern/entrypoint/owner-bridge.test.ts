import { afterEach, describe, expect, it, vi } from 'vitest';

import { diagnoseTavernHostFailure } from '../shared/diagnostics';
import { WorkshopBootstrapError } from './bootstrap-error';
import { createWorkshopTavernOwnerBridge } from './owner-bridge';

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

function persistedWorldbookEntry(
  overrides: Readonly<Record<string, unknown>> = {},
): Readonly<Record<string, unknown>> {
  return {
    uid: 1,
    displayIndex: 0,
    comment: 'Persisted entry',
    disable: false,
    constant: false,
    selective: true,
    key: ['/persisted/gu'],
    selectiveLogic: 0,
    keysecondary: [],
    scanDepth: null,
    vectorized: false,
    position: 4,
    role: 0,
    depth: 4,
    order: 100,
    content: 'Persisted content',
    useProbability: true,
    probability: 100,
    excludeRecursion: false,
    preventRecursion: false,
    delayUntilRecursion: false,
    sticky: null,
    cooldown: null,
    delay: null,
    group: '',
    groupOverride: false,
    groupWeight: 100,
    useGroupScoring: null,
    outletName: '',
    matchWholeWords: null,
    caseSensitive: null,
    automationId: '',
    matchPersonaDescription: false,
    matchCharacterDescription: false,
    matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false,
    matchScenario: false,
    matchCreatorNotes: false,
    triggers: [],
    ignoreBudget: false,
    ...overrides,
  };
}

function projectedWorldbookEntry(
  overrides: Readonly<Record<string, unknown>> = {},
): Readonly<Record<string, unknown>> {
  const raw = persistedWorldbookEntry(overrides);
  return {
    uid: raw.uid,
    name: raw.comment,
    enabled: !raw.disable,
    strategy: {
      type: raw.constant ? 'constant' : 'selective',
      keys: raw.key,
      keys_secondary: {
        logic: 'and_any',
        keys: raw.selective === true ? raw.keysecondary : [],
      },
      scan_depth: 'same_as_global',
    },
    position: {
      type: 'at_depth',
      role: 'system',
      depth: raw.depth,
      order: raw.order,
    },
    content: raw.content,
    probability: raw.probability,
    recursion: {
      prevent_incoming: raw.excludeRecursion,
      prevent_outgoing: raw.preventRecursion,
      delay_until: null,
    },
    effect: { sticky: null, cooldown: null, delay: null },
    group: raw.group,
    groupOverride: raw.groupOverride,
    groupWeight: raw.groupWeight,
    useGroupScoring: raw.useGroupScoring,
    outletName: raw.outletName,
    matchWholeWords: raw.matchWholeWords,
    caseSensitive: raw.caseSensitive,
    automationId: raw.automationId,
    matchPersonaDescription: raw.matchPersonaDescription,
    matchCharacterDescription: raw.matchCharacterDescription,
    matchCharacterPersonality: raw.matchCharacterPersonality,
    matchCharacterDepthPrompt: raw.matchCharacterDepthPrompt,
    matchScenario: raw.matchScenario,
    matchCreatorNotes: raw.matchCreatorNotes,
    triggers: raw.triggers,
    ignoreBudget: raw.ignoreBudget,
  };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('Workshop Tavern lifecycle bridge', () => {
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
  });

  it('exposes narrow lifecycle operations with durable binding confirmation', async () => {
    const listener = vi.fn();
    const eventOn = vi.fn();
    const eventRemoveListener = vi.fn();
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
    const saveSettings = vi.fn(async () => {
      if (persistSettings) persistedAdditional = pendingAdditional;
    });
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
    const source = {
      fetch,
      eventOn,
      getCurrentCharacterId,
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames,
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: vi.fn(),
      setCurrentCharLorebooks,
      eventRemoveListener,
      builtin: { saveSettings },
      SillyTavern: {
        getContext: () => ({ getRequestHeaders: () => ({}) }),
      },
    } as unknown as Window;

    expect(() => createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities({
        ...(source as unknown as Record<string, unknown>),
        builtin: {},
      } as unknown as Window),
    )).toThrow('builtin.saveSettings');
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
    await rebind('character.png', currentBindings, targetBindings);
    expect(setCurrentCharLorebooks).toHaveBeenCalledWith(
      { additional: targetBindings.additional },
    );
    expect(saveSettings).toHaveBeenCalledOnce();
    persistSettings = false;
    persistedAdditional = currentBindings.additional;
    await expect(rebind(
      'character.png',
      currentBindings,
      targetBindings,
    )).rejects.toThrow('persistence was not confirmed');
    expect(setCurrentCharLorebooks).toHaveBeenCalledTimes(2);
    expect(saveSettings).toHaveBeenCalledTimes(2);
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
    expect(saveSettings).toHaveBeenCalledTimes(2);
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
    const saveSettings = vi.fn(async () => undefined);
    const source = {
      fetch: vi.fn(() => settings),
      eventOn: vi.fn(),
      getCurrentCharacterId: vi.fn(() => currentCharacterId),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames: vi.fn(() => observedBindings),
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: vi.fn(),
      setCurrentCharLorebooks,
      builtin: { saveSettings },
      SillyTavern: {
        getContext: () => ({ getRequestHeaders: () => ({}) }),
      },
    } as unknown as Window;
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
    expect(saveSettings).not.toHaveBeenCalled();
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
    const source = {
      eventOn: vi.fn(),
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      getTavernRegexes: legacyRegexReader,
      getExtensionStatus,
      createOrReplaceWorldbook: vi.fn(),
      builtin: { saveSettings: vi.fn(async () => undefined) },
      SillyTavern: { getContext: () => context },
    } as unknown as Window;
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
    const source = {
      eventOn: vi.fn(),
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      createOrReplaceWorldbook: vi.fn(),
      builtin: { saveSettings: vi.fn(async () => undefined) },
      SillyTavern: {
        getContext: () => ({
          getOneCharacter,
          selectCharacterById,
          reloadCurrentChat,
        }),
      },
    } as unknown as Window;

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
    const originalRegexes = [{
      id: 'existing',
      scriptName: 'Managed',
      hostOnly: { preserve: true },
    }];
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
          data: { extensions: { regex_scripts: originalRegexes } },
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
    const source = {
      document: document.implementation.createHTMLDocument(),
      parent: { document } as unknown as Window,
      fetch,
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
      SillyTavern: { getContext: () => context },
    } as unknown as Window;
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
    const source = {
      fetch,
      eventOn: vi.fn(),
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames: vi.fn(() => ({
        primary: 'Memory primary',
        additional: ['Memory additional'],
      })),
      getWorldbook: vi.fn(),
      createOrReplaceWorldbook: vi.fn(),
      builtin: { saveSettings: vi.fn(async () => undefined) },
      SillyTavern: { getContext: () => context },
    } as unknown as Window;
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
    )()).rejects.toThrow('Regex state was not synchronized');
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
      const source = {
        fetch,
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
        SillyTavern: { getContext: () => context },
      } as unknown as Window;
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
    const source = {
      fetch,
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
      SillyTavern: {
        getContext: () => context,
      },
    } as unknown as Window;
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
    if (failure === 'malformed-readback') {
      await expect(mutationResult).rejects.toMatchObject({ reason: 'host-json-invalid', cause: { message: 'Malformed character JSON' } });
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

  it('reads and mutates the current raw character Regex collection without losing host data', async () => {
    const rawRegexes = [
      {
        id: 'local-regex',
        scriptName: 'Local Regex',
        substituteRegex: 2,
        minDepth: null,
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
    const source = {
      fetch,
      eventOn: vi.fn(() => ({ stop: vi.fn() })),
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      replaceTavernRegexes,
      createOrReplaceWorldbook: vi.fn(),
      rebindCharWorldbooks: vi.fn(),
      builtin: { saveSettings: vi.fn(async () => undefined) },
      SillyTavern: {
        getContext: () => context,
      },
    } as unknown as Window;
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
    expect(observed).toEqual(rawRegexes);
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
      rawRegexes[0],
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
    expect(persistedRegexes.map((entry) => (
      (entry as { id: string }).id
    ))).toEqual(['local-regex', 'built-in', 'new-managed', 'managed']);
    expect(persistedRegexes).not.toBe(rawRegexes);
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
    const source = {
      eventOn: vi.fn(),
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(() => []),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: cachedWorldbook,
      createOrReplaceWorldbook: vi.fn(),
      builtin: { saveSettings: vi.fn(async () => undefined) },
      fetch,
      SillyTavern: { getContext: () => ({}) },
    } as unknown as Window;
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
    const source = {
      eventOn: vi.fn(),
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames: vi.fn(),
      createOrReplaceWorldbook: vi.fn(),
      builtin: { saveSettings: vi.fn(async () => undefined) },
      fetch: vi.fn(async () => ({
        ok: true,
        json: async () => responseData,
      })),
      SillyTavern: { getContext: () => ({}) },
    } as unknown as Window;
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
    const source = {
      eventOn: vi.fn(() => ({ stop })),
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(() => currentNames),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: write,
      rebindCharWorldbooks: vi.fn(),
      builtin: { saveSettings: vi.fn(async () => undefined) },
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
    } as unknown as Window;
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

  it('rejects ambiguous raw Regex identities and stale merge locators before writing', async () => {
    const writeExtensionField = vi.fn();
    const rawRegexes = [
      { id: 'duplicate', scriptName: 'First' },
      { id: 'duplicate', scriptName: 'Second' },
    ];
    const source = {
      fetch: vi.fn(),
      eventOn: vi.fn(() => ({ stop: vi.fn() })),
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: vi.fn(),
      rebindCharWorldbooks: vi.fn(),
      builtin: { saveSettings: vi.fn(async () => undefined) },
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
    } as unknown as Window;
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
    const source = {
      fetch: vi.fn(),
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
    } as unknown as Window;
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

  it('treats a missing current-character raw Regex collection as empty', async () => {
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
          json_data: JSON.stringify({ data: { extensions: {} } }),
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
        json_data: JSON.stringify({ data }),
      };
    });
    const selectCharacterById = vi.fn(async (
      characterId: number,
      options: Readonly<{ switchMenu: boolean }>,
    ) => {
      expect(characterId).toBe(3);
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
    const source = {
      fetch,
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
      SillyTavern: {
        getContext: () => context,
      },
    } as unknown as Window;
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

  it('writes character Regexes when the host character record omits json_data', async () => {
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
        },
      },
      getRequestHeaders: () => ({}),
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
      };
    });
    const selectCharacterById = vi.fn(async (
      characterId: number,
      options: Readonly<{ switchMenu: boolean }>,
    ) => {
      expect(characterId).toBe(3);
      expect(options).toEqual({ switchMenu: false });
    });
    const reloadCurrentChat = vi.fn(async () => undefined);
    context.getOneCharacter = getOneCharacter;
    context.selectCharacterById = selectCharacterById;
    context.reloadCurrentChat = reloadCurrentChat;
    const source = {
      fetch,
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
      SillyTavern: {
        getContext: () => context,
      },
    } as unknown as Window;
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
    expect(getOneCharacter).toHaveBeenCalledOnce();
    expect(selectCharacterById).toHaveBeenCalledOnce();
    expect(reloadCurrentChat).toHaveBeenCalledOnce();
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
    const source = {
      fetch,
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
      SillyTavern: {
        getContext: () => context,
      },
    } as unknown as Window;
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

  it('classifies malformed in-memory Regex data before writing', async () => {
    const fetch = vi.fn(async () => ({ ok: true }));
    const brokenRegexes = ['broken'];
    const context: Record<string, unknown> = {
      characterId: 3,
      characters: {
        3: {
          avatar: 'character.png',
          data: { extensions: { regex_scripts: brokenRegexes } },
        },
      },
      getRequestHeaders: () => ({}),
    };
    const source = {
      fetch,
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
      SillyTavern: {
        getContext: () => context,
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source),
    );

    const failure: unknown = await ((
      bridge.mutateWorkshopCharacterRegexes as (
        input: unknown,
      ) => Promise<void>
    )({
      target: { sessionIndex: 3, avatar: 'character.png' },
      expectedRawRegexes: brokenRegexes,
      removals: [],
      updates: [],
      managedOrderIds: [],
    })).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(diagnoseTavernHostFailure(failure)).toEqual({
      reason: 'schema-invalid',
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
    const source = {
      fetch,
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
      SillyTavern: {
        getContext: () => context,
      },
    } as unknown as Window;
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

  it('switches only selected raw Worldbook entries and durably confirms the clone', async () => {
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
    const source = {
      eventOn,
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: vi.fn(),
      rebindCharWorldbooks: vi.fn(),
      builtin: { saveSettings: vi.fn(async () => undefined) },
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
    } as unknown as Window;
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source, { eventRemoveListener }),
    );

    await (
      bridge.setWorkshopWorldbookEntriesEnabled as (
        name: string,
        changes: unknown,
      ) => Promise<void>
    )('Primary', [{ uid: 7, expectedEnabled: true, enabled: false }]);

    expect(saveWorldInfo).toHaveBeenCalledOnce();
    const [, written] = saveWorldInfo.mock.calls[0] ?? [];
    expect(written).not.toBe(currentData);
    expect(written).toEqual({
      ...currentData,
      entries: {
        ...currentData.entries,
        primary: { ...currentData.entries.primary, disable: true },
      },
    });
    expect(JSON.stringify((written as typeof currentData).entries.alpha))
      .toBe(JSON.stringify(currentData.entries.alpha));
    expect(JSON.stringify((written as typeof currentData).entries.omega))
      .toBe(JSON.stringify(currentData.entries.omega));
    expect(JSON.stringify((written as typeof currentData).hostMetadata))
      .toBe(JSON.stringify(currentData.hostMetadata));
    expect(Object.keys((written as typeof currentData).entries))
      .toEqual(Object.keys(currentData.entries));
    expect(currentData.entries.primary.disable).toBe(false);
    expect(reloadWorldInfoEditor).toHaveBeenCalledWith('Primary');
    expect(source.fetch).toHaveBeenCalledTimes(4);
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
    const source = {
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
    } as unknown as Window;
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
    const source = {
      eventOn,
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(() => ['Primary']),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: write,
      rebindCharWorldbooks: vi.fn(),
      builtin: { saveSettings: vi.fn(async () => undefined) },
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
    } as unknown as Window;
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
    listeners.get('worldinfo_updated')?.('Other', {});
    await vi.waitFor(() => expect(source.fetch).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    expect(settled).toBe(false);

    listeners.get('worldinfo_updated')?.('Primary', persistedData);
    await expect(pending).resolves.toBe(false);
    expect(source.fetch).toHaveBeenCalledTimes(4);
    expect(eventRemoveListener).toHaveBeenCalledOnce();
    expect(listeners.has('worldinfo_updated')).toBe(false);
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
    const source = {
      eventOn: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
        listeners.set(event, listener);
      }),
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(() => ['Primary']),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      createOrReplaceWorldbook: write,
      builtin: { saveSettings: vi.fn(async () => undefined) },
      fetch: vi.fn(async (pathname: string) => ({
        ok: true,
        json: async () => pathname === '/api/settings/get'
          ? persistedTavernSettings(['Primary'])
          : backendData,
      })),
      SillyTavern: { getContext: () => ({}) },
    } as unknown as Window;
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
    await vi.waitFor(() => expect(source.fetch).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    expect(settled).toBe(false);

    backendData = target;
    listeners.get('worldinfo_updated')?.('Primary', target);
    await expect(pending).resolves.toBe(false);
    expect(source.fetch).toHaveBeenCalledTimes(4);
    expect(eventRemoveListener).toHaveBeenCalledOnce();
  });

  it('ignores early and stale same-name events until the target save', async () => {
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
    const source = {
      eventOn,
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(() => ['Managed']),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: write,
      rebindCharWorldbooks: vi.fn(),
      builtin: { saveSettings: vi.fn(async () => undefined) },
      fetch: readPersisted,
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({}),
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernOwnerBridge(
      withRequiredOwnerCapabilities(source, { eventRemoveListener }),
    );
    let settled = false;

    const pending = (
      bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>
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
    await vi.waitFor(() => expect(readPersisted).toHaveBeenCalledTimes(2));
    expect(settled).toBe(false);

    listeners.get('worldinfo_updated')?.('Managed', staleData);
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(readPersisted).toHaveBeenCalledTimes(2);

    listeners.get('worldinfo_updated')?.('Managed', targetData);
    await expect(pending).resolves.toBe(true);
    expect(readPersisted).toHaveBeenCalledTimes(4);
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
    const source = {
      eventOn,
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(() => ['Primary']),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: write,
      rebindCharWorldbooks: vi.fn(),
      builtin: { saveSettings: vi.fn(async () => undefined) },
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
    } as unknown as Window;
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
    expect(source.fetch).toHaveBeenCalledTimes(4);
    expect(eventRemoveListener).toHaveBeenCalledOnce();
  });
});
