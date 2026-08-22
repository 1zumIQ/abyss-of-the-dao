import { describe, expect, it, vi } from 'vitest';

import {
  controllerUrlForBootstrap,
  createWorkshopTavernBridge,
} from './bootstrap';

describe('Workshop Tavern bootstrap URL', () => {
  it.each([
    [
      'https://cdn.example.com/scripts/prod/latest/daoyuan-workshop.js',
      'https://cdn.example.com/scripts/prod/latest/daoyuan-workshop-controller.js',
    ],
    [
      'https://cdn.example.com/scripts/preview/latest/daoyuan-workshop.min.js',
      'https://cdn.example.com/scripts/preview/latest/daoyuan-workshop-controller.min.js',
    ],
    [
      'https://cdn.example.com/scripts/prod/releases/release-1/daoyuan-workshop.min.js',
      'https://cdn.example.com/scripts/prod/releases/release-1/daoyuan-workshop-controller.min.js',
    ],
  ])('keeps bootstrap and controller on the same channel/release', (input, expected) => {
    expect(controllerUrlForBootstrap(input)).toBe(expected);
  });

  it('rejects a non-Workshop bootstrap URL', () => {
    expect(() => controllerUrlForBootstrap(
      'https://cdn.example.com/scripts/prod/latest/other.js',
    )).toThrow('not canonical');
  });
});

describe('Workshop Tavern lifecycle bridge', () => {
  it('exposes a narrow chat-change subscription and preserves cleanup', () => {
    const stop = vi.fn();
    const listener = vi.fn();
    const eventOn = vi.fn(() => ({ stop }));
    const getTavernVersion = vi.fn(() => '1.18.0');
    const source = {
      eventOn,
      getTavernVersion,
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: vi.fn(),
      rebindCharWorldbooks: vi.fn(),
      SillyTavern: {
        getContext: () => ({ getRequestHeaders: () => ({}) }),
      },
    } as unknown as Window;

    const bridge = createWorkshopTavernBridge(source);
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
  });

  it('reads and mutates the current raw character Regex collection without losing host data', async () => {
    const rawRegexes = [
      {
        id: 'local-regex',
        scriptName: 'Local Regex',
        substituteRegex: 2,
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
    const source = {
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
      SillyTavern: {
        getContext: () => ({
          characterId: 2,
          characters: {
            2: { data: { extensions: { regex_scripts: rawRegexes } } },
          },
          getRequestHeaders: () => ({}),
          writeExtensionField,
          reloadCurrentChat,
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernBridge(source);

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
      removeIds: ['obsolete'],
      updates: [
        {
          id: 'built-in',
          scriptName: 'Reviewed built-in',
          mode: 'merge',
          fields: { disabled: false, replaceString: 'reviewed' },
        },
        {
          id: 'managed',
          scriptName: 'Managed replacement',
          mode: 'replace',
          fields: { substituteRegex: 0, managedOnly: true },
        },
        {
          id: 'new-managed',
          scriptName: 'New managed Regex',
          mode: 'replace',
          fields: { substituteRegex: 1, newOnly: true },
        },
      ],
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
        substituteRegex: 0,
        managedOnly: true,
        id: 'managed',
        scriptName: 'Managed replacement',
      },
      {
        substituteRegex: 1,
        newOnly: true,
        id: 'new-managed',
        scriptName: 'New managed Regex',
      },
    ]);
    expect((written as unknown[]).map((entry) => (
      (entry as { id: string }).id
    ))).toEqual(['local-regex', 'built-in', 'managed', 'new-managed']);
    expect(written).not.toBe(rawRegexes);
    expect(rawRegexes[1]).toMatchObject({ disabled: true });
    expect(reloadCurrentChat).toHaveBeenCalledOnce();
    expect(replaceTavernRegexes).not.toHaveBeenCalled();
    expect(bridge).not.toHaveProperty('replaceTavernRegexes');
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
      SillyTavern: {
        getContext: () => ({
          characterId: 'current',
          characters: {
            current: { data: { extensions: { regex_scripts: rawRegexes } } },
          },
          getRequestHeaders: () => ({}),
          writeExtensionField,
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernBridge(source);
    const mutate = bridge.mutateWorkshopCharacterRegexes as (
      input: unknown,
    ) => Promise<void>;

    await expect(mutate({
      removeIds: [],
      updates: [{
        id: 'duplicate',
        scriptName: 'First',
        mode: 'merge',
        fields: { disabled: false },
      }],
    })).rejects.toThrow('Regex mutation is incompatible');
    rawRegexes.pop();
    await expect(mutate({
      removeIds: [],
      updates: [{
        id: 'duplicate',
        scriptName: 'Stale name',
        mode: 'merge',
        fields: { disabled: false },
      }],
    })).rejects.toThrow('Regex mutation is incompatible');
    expect(writeExtensionField).not.toHaveBeenCalled();
  });

  it('rejects a missing current-character raw Regex shape', () => {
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
      SillyTavern: {
        getContext: () => ({
          characterId: 3,
          characters: { 3: { data: { extensions: {} } } },
          getRequestHeaders: () => ({}),
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernBridge(source);

    expect(() => (
      bridge.getWorkshopCharacterRegexes as () => unknown[]
    )()).toThrow('Regex data is incompatible');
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
    const bridge = createWorkshopTavernBridge(source);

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
    } = {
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
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({}),
          loadWorldInfo: vi.fn(async () => currentData),
          saveWorldInfo,
          reloadWorldInfoEditor: vi.fn(),
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernBridge(source);
    const setEnabled = bridge.setWorkshopWorldbookEntriesEnabled as (
      name: string,
      changes: unknown,
    ) => Promise<void>;

    await expect(setEnabled('Primary', [{
      uid: 4,
      expectedEnabled: true,
      enabled: false,
    }])).rejects.toThrow('Worldbook data is incompatible');
    currentData = { entries: { one: { uid: 4, disable: false } } };
    await expect(setEnabled('Primary', [{
      uid: 4,
      expectedEnabled: false,
      enabled: false,
    }])).rejects.toThrow('Worldbook state changed');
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
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: write,
      rebindCharWorldbooks: vi.fn(),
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
    const bridge = createWorkshopTavernBridge(source);
    let settled = false;

    const pending = (
      bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>
    )('Primary', [], { render: 'none' }).then((result) => {
      settled = true;
      return result;
    });
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    listeners.get('worldinfo_updated')?.('Other', {});
    await vi.waitFor(() => expect(loadWorldInfo).toHaveBeenCalledOnce());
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
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: write,
      rebindCharWorldbooks: vi.fn(),
      fetch: readPersisted,
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({}),
          loadWorldInfo,
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernBridge(source);
    let settled = false;

    const pending = (
      bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>
    )('Managed', [{ uid: 1 }], { render: 'none' }).then((result) => {
      settled = true;
      return result;
    });
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(loadWorldInfo).toHaveBeenCalledOnce());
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
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: write,
      rebindCharWorldbooks: vi.fn(),
      fetch: vi.fn(async () => ({ ok: false })),
      SillyTavern: {
        getContext: () => ({
          getRequestHeaders: () => ({}),
          loadWorldInfo,
        }),
      },
    } as unknown as Window;
    const bridge = createWorkshopTavernBridge(source);

    const pending = (
      bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>
    )('Primary', [], { render: 'none' });
    const rejected = expect(pending).rejects.toThrow(
      'Worldbook persistence read failed',
    );
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(loadWorldInfo).toHaveBeenCalledOnce());
    await Promise.resolve();
    listeners.get('worldinfo_updated')?.('Primary', persistedData);

    await rejected;
    expect(stop).toHaveBeenCalledOnce();
  });
});
