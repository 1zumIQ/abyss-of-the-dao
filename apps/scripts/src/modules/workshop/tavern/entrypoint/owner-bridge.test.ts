import { describe, expect, it, vi } from 'vitest';

import { createWorkshopTavernOwnerBridge } from './owner-bridge';

describe('Workshop Tavern lifecycle bridge', () => {
  it('exposes narrow lifecycle operations with durable binding confirmation', async () => {
    const stop = vi.fn();
    const listener = vi.fn();
    const eventOn = vi.fn(() => ({ stop }));
    const getTavernVersion = vi.fn(() => '1.18.0');
    const getCurrentCharacterId = vi.fn(() => 'character.png');
    const currentBindings = { primary: 'Primary', additional: ['Existing'] };
    const targetBindings = {
      primary: 'Primary',
      additional: ['Existing', 'Managed'],
    };
    const getCharWorldbookNames = vi.fn(() => currentBindings);
    const rebindCharWorldbooks = vi.fn();
    const saveSettings = vi.fn(async () => undefined);
    let persistedAdditional = targetBindings.additional;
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
      }),
    }));
    const source = {
      fetch,
      eventOn,
      getTavernVersion,
      getCurrentCharacterId,
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames,
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: vi.fn(),
      rebindCharWorldbooks,
      builtin: { saveSettings },
      SillyTavern: {
        getContext: () => ({ getRequestHeaders: () => ({}) }),
      },
    } as unknown as Window;

    expect(() => createWorkshopTavernOwnerBridge({
      ...(source as unknown as Record<string, unknown>),
      builtin: {},
    } as unknown as Window)).toThrow('builtin.saveSettings');
    const bridge = createWorkshopTavernOwnerBridge(source);
    const subscription = (
      bridge.onChatChanged as (callback: () => void) => { stop(): void }
    )(listener);
    subscription.stop();

    expect(eventOn).toHaveBeenCalledWith('chat_id_changed', listener);
    expect(stop).toHaveBeenCalledOnce();
    expect(bridge.getTavernVersion).toEqual(expect.any(Function));
    expect((bridge.getTavernVersion as () => string)()).toBe('1.18.0');
    expect(getTavernVersion).toHaveBeenCalledOnce();
    expect(bridge).not.toHaveProperty('eventOn');
    expect(bridge).not.toHaveProperty('rebindCharWorldbooks');
    expect(bridge).not.toHaveProperty('saveSettings');
    const rebind = bridge.rebindWorkshopCharacterWorldbooks as (
      expectedCharacterId: string,
      expectedBindings: unknown,
      targetBindings: unknown,
    ) => Promise<void>;
    await rebind('character.png', currentBindings, targetBindings);
    expect(rebindCharWorldbooks).toHaveBeenCalledWith(
      'current',
      { additional: targetBindings.additional },
    );
    expect(saveSettings).toHaveBeenCalledOnce();
    persistedAdditional = currentBindings.additional;
    await expect(rebind(
      'character.png',
      currentBindings,
      targetBindings,
    )).rejects.toThrow('persistence was not confirmed');
    expect(rebindCharWorldbooks).toHaveBeenCalledTimes(2);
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
    expect(rebindCharWorldbooks).toHaveBeenCalledTimes(4);
    expect(saveSettings).toHaveBeenCalledTimes(4);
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
    expect(rebindCharWorldbooks).toHaveBeenCalledTimes(4);
  });

  it('reads and mutates the current raw character Regex collection without losing host data', async () => {
    const rawRegexes = [
      {
        id: 'local-regex',
        scriptName: 'Local Regex',
        substituteRegex: 2,
        minDepth: Number.NaN,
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
    const reloadCurrentChat = vi.fn(async () => undefined);
    const replaceTavernRegexes = vi.fn();
    const fetch = vi.fn(async () => ({
      ok: true,
      json: async () => {
        const written = writeExtensionField.mock.calls.at(-1)?.[2];
        return {
          data: {
            extensions: {
              regex_scripts: JSON.parse(JSON.stringify(written)) as unknown,
            },
          },
        };
      },
    }));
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
        getContext: () => ({
          characterId: 2,
          characters: {
            2: {
              avatar: 'character.png',
              data: { extensions: { regex_scripts: rawRegexes } },
            },
          },
          getRequestHeaders: () => ({}),
          writeExtensionField,
          reloadCurrentChat,
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernOwnerBridge(source);

    const observed = (
      bridge.getWorkshopCharacterRegexes as () => unknown[]
    )() as typeof rawRegexes;
    expect(observed).toEqual(rawRegexes);
    expect(observed).not.toBe(rawRegexes);
    expect(observed[0]?.unknown).not.toBe(rawRegexes[0]?.unknown);

    await (
      bridge.mutateWorkshopCharacterRegexes as (
        input: unknown,
      ) => Promise<void>
    )({
      expectedCharacterId: 'character.png',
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

    expect(writeExtensionField).toHaveBeenCalledOnce();
    const writeCall = writeExtensionField.mock.calls[0];
    expect(writeCall).toBeDefined();
    const [characterId, field, written] = writeCall as [
      string,
      string,
      unknown,
    ];
    expect(characterId).toBe('2');
    expect(field).toBe('regex_scripts');
    expect(written).toEqual([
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
    expect((written as unknown[]).map((entry) => (
      (entry as { id: string }).id
    ))).toEqual(['local-regex', 'built-in', 'new-managed', 'managed']);
    expect(written).not.toBe(rawRegexes);
    expect(rawRegexes[1]).toMatchObject({ disabled: true });
    expect(reloadCurrentChat).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(
      '/api/characters/get',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ avatar_url: 'character.png' }),
        cache: 'no-cache',
      }),
    );
    expect(replaceTavernRegexes).not.toHaveBeenCalled();
    expect(bridge).not.toHaveProperty('replaceTavernRegexes');
  });

  it('reads raw managed Worldbooks and rejects owner-boundary target races', async () => {
    const original = {
      entries: { 1: { uid: 1, content: 'captured' } },
      hostOnly: { preserve: true },
    };
    let currentNames = ['Managed'];
    let currentData: unknown = original;
    const loadWorldInfo = vi.fn(async () => currentData);
    const write = vi.fn();
    const stop = vi.fn();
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
      fetch: vi.fn(),
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({}),
          loadWorldInfo,
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernOwnerBridge(source);
    const readRaw = bridge.getWorkshopWorldbookRaw as (
      name: string,
    ) => Promise<unknown | null>;
    const replace = bridge.createOrReplaceWorldbook as (
      ...args: unknown[]
    ) => Promise<unknown>;

    const captured = await readRaw('Managed');
    expect(captured).toEqual(original);
    expect(captured).not.toBe(original);

    currentData = {
      entries: { 1: { uid: 1, content: 'locally changed' } },
      hostOnly: { preserve: true },
    };
    await expect(replace(
      'Managed',
      [{ uid: 1 }],
      { render: 'none' },
      captured,
    )).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
    });

    currentNames = [];
    expect(await readRaw('Managed')).toBeNull();
    currentNames = ['Managed', 'Managed'];
    await expect(readRaw('Managed')).rejects.toThrow(
      'Worldbook names are incompatible',
    );
    currentNames = ['Managed'];
    await expect(replace(
      'Managed',
      [{ uid: 1 }],
      { render: 'none' },
      null,
    )).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
    });
    expect(write).not.toHaveBeenCalled();
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('rejects ambiguous raw Regex identities and stale merge locators before writing', async () => {
    const writeExtensionField = vi.fn();
    const rawRegexes = [
      { id: 'duplicate', scriptName: 'First' },
      { id: 'duplicate', scriptName: 'Second' },
    ];
    const source = {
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
    const bridge = createWorkshopTavernOwnerBridge(source);
    const mutate = bridge.mutateWorkshopCharacterRegexes as (
      input: unknown,
    ) => Promise<void>;

    await expect(mutate({
      expectedCharacterId: 'character.png',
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
    rawRegexes.push({ id: 'local-collision', scriptName: 'First' });
    await expect(mutate({
      expectedCharacterId: 'character.png',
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
      expectedCharacterId: 'character.png',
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
    const mutate = createWorkshopTavernOwnerBridge(source)
      .mutateWorkshopCharacterRegexes as (input: unknown) => Promise<void>;
    const replacement = {
      expectedCharacterId: 'first.png',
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
      { id: 'local-marker-collision', scriptName: 'Managed' },
    );
    await expect(mutate(replacement)).rejects.toThrow(
      'Regex mutation is incompatible',
    );
    firstRegexes.splice(0, 1, {
      id: 'new-managed',
      scriptName: 'Local collision',
    });
    await expect(mutate({
      expectedCharacterId: 'first.png',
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
      expectedCharacterId: 'first.png',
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
    expect(writeExtensionField).not.toHaveBeenCalled();
  });

  it('treats a missing current-character raw Regex collection as empty', async () => {
    const writeExtensionField = vi.fn(async (
      _characterId: string,
      _field: string,
      _value: unknown,
    ) => undefined);
    const fetch = vi.fn(async () => ({
      ok: true,
      json: async () => {
        const written = writeExtensionField.mock.calls.at(-1)?.[2];
        return {
          data: {
            extensions: {
              regex_scripts: JSON.parse(JSON.stringify(written)) as unknown,
            },
          },
        };
      },
    }));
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
        getContext: () => ({
          characterId: 3,
          characters: {
            3: { avatar: 'character.png', data: { extensions: {} } },
          },
          getRequestHeaders: () => ({}),
          writeExtensionField,
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernOwnerBridge(source);

    expect((
      bridge.getWorkshopCharacterRegexes as () => unknown[]
    )()).toEqual([]);
    await expect((bridge.mutateWorkshopCharacterRegexes as (
      input: unknown,
    ) => Promise<void>)({
      expectedCharacterId: 'character.png',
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
    expect(writeExtensionField).toHaveBeenCalledWith(
      '3',
      'regex_scripts',
      [{ id: 'first-install', scriptName: 'First install', disabled: false }],
    );
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: { extensions: { regex_scripts: undefined } },
      }),
    });
    await expect((bridge.mutateWorkshopCharacterRegexes as (
      input: unknown,
    ) => Promise<void>)({
      expectedCharacterId: 'character.png',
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
    })).rejects.toThrow('persistence was not confirmed');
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
    const stop = vi.fn();
    const eventOn = vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, listener);
      return { stop };
    });
    const saveWorldInfo = vi.fn(async (name: string, data: unknown) => {
      persistedData = data;
      listeners.get('worldinfo_updated')?.(name, data);
    });
    const reloadWorldInfoEditor = vi.fn();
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
      fetch: vi.fn(async () => ({
        ok: true,
        json: async () => persistedData,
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
    const bridge = createWorkshopTavernOwnerBridge(source);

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
    expect(source.fetch).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledOnce();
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
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({}),
          loadWorldInfo: vi.fn(async () => currentData),
          saveWorldInfo,
          reloadWorldInfoEditor: vi.fn(),
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernOwnerBridge(source);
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
    const persistedData = { entries: { 1: { uid: 1 } } };
    const loadWorldInfo = vi.fn(async () => persistedData);
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const stop = vi.fn();
    const eventOn = vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, listener);
      return { stop };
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
      fetch: vi.fn(async () => ({
        ok: true,
        json: async () => persistedData,
      })),
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({ 'X-CSRF-Token': 'test' }),
          loadWorldInfo,
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernOwnerBridge(source);
    let settled = false;

    const pending = (
      bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>
    )('Primary', [], { render: 'none' }, persistedData).then((result) => {
      settled = true;
      return result;
    });
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    listeners.get('worldinfo_updated')?.('Other', {});
    await vi.waitFor(() => expect(loadWorldInfo).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    expect(settled).toBe(false);

    listeners.get('worldinfo_updated')?.('Primary', persistedData);
    await expect(pending).resolves.toBe(false);
    expect(stop).toHaveBeenCalledOnce();
  });

  it('ignores early and stale same-name events until the target save', async () => {
    const createdData = { entries: {} };
    const staleData = { entries: { 1: { uid: 1, content: 'stale' } } };
    const targetData = { entries: { 1: { uid: 1, content: 'target' } } };
    let backendData = staleData;
    const loadWorldInfo = vi.fn(async () => targetData);
    const readPersisted = vi.fn(async () => {
      const responseData = backendData;
      return {
        ok: true,
        json: async () => responseData,
      };
    });
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const stop = vi.fn();
    const eventOn = vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, listener);
      return { stop };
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
          loadWorldInfo,
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernOwnerBridge(source);
    let settled = false;

    const pending = (
      bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>
    )('Managed', [{ uid: 1 }], { render: 'none' }, targetData).then((result) => {
      settled = true;
      return result;
    });
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(loadWorldInfo).toHaveBeenCalledTimes(2));
    expect(settled).toBe(false);

    listeners.get('worldinfo_updated')?.('Managed', staleData);
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(readPersisted).not.toHaveBeenCalled();

    backendData = targetData;
    listeners.get('worldinfo_updated')?.('Managed', targetData);
    await expect(pending).resolves.toBe(true);
    expect(readPersisted).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledOnce();
  });

  it('fails closed when the persisted Worldbook cannot be read back', async () => {
    const persistedData = { entries: { 1: { uid: 1 } } };
    const loadWorldInfo = vi.fn(async () => persistedData);
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const stop = vi.fn();
    const eventOn = vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, listener);
      return { stop };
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
      fetch: vi.fn(async () => ({ ok: false })),
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({}),
          loadWorldInfo,
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernOwnerBridge(source);

    const pending = (
      bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>
    )('Primary', [], { render: 'none' }, persistedData);
    const rejected = expect(pending).rejects.toThrow(
      'Worldbook persistence read failed',
    );
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(loadWorldInfo).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    listeners.get('worldinfo_updated')?.('Primary', persistedData);

    await rejected;
    expect(stop).toHaveBeenCalledOnce();
  });
});
