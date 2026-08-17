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
