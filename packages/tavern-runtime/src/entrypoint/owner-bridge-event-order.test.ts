import { afterEach, describe, expect, it, vi } from 'vitest';

import { HOST_READ_TIMEOUT_MS, HOST_WRITE_TIMEOUT_MS } from '../host-operations/errors';
import { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { persistedWorldbookEntry, projectedWorldbookEntry } from './__fixtures__/worldbook-entry';

type Listener = (...args: unknown[]) => unknown;

/**
 * SillyTavern's EventEmitter as of 1.19.0: `emit` snapshots the listeners and
 * awaits them one at a time, catching errors, so an unsettled listener
 * withholds the event from every later one. `makeFirst` moves or prepends.
 */
function sillyTavernEmitter() {
  const events = new Map<string, Listener[]>();
  const listeners = (event: string): Listener[] => {
    const registered = events.get(event) ?? [];
    events.set(event, registered);
    return registered;
  };
  const remove = (event: string, listener: Listener) => {
    const registered = listeners(event);
    const index = registered.indexOf(listener);
    if (index >= 0) registered.splice(index, 1);
  };
  return {
    on: (event: string, listener: Listener) => { listeners(event).push(listener); },
    makeFirst: (event: string, listener: Listener) => {
      remove(event, listener);
      listeners(event).unshift(listener);
    },
    removeListener: remove,
    emit: async (event: string, ...args: unknown[]) => {
      for (const listener of listeners(event).slice()) {
        try {
          await listener(...args);
        } catch {
          // SillyTavern logs and continues.
        }
      }
    },
    count: (event: string) => listeners(event).length,
  };
}

type Emitter = ReturnType<typeof sillyTavernEmitter>;

/** Tavern Helper's event functions over the emitter, with or without `eventMakeFirst`. */
function helperEvents(emitter: Emitter, makeFirst: boolean) {
  return {
    eventOn: vi.fn((event: string, listener: Listener) => emitter.on(event, listener)),
    eventRemoveListener: vi.fn((event: string, listener: Listener) => emitter.removeListener(event, listener)),
    ...(makeFirst
      ? { eventMakeFirst: vi.fn((event: string, listener: Listener) => emitter.makeFirst(event, listener)) }
      : {}),
  };
}

/** An earlier extension listener whose postprocessing never settles until released. */
function blockEarlierListeners(emitter: Emitter, event: string): () => void {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  emitter.on(event, () => pending);
  return release;
}

function settingsResponse(extraBooks: readonly string[], worldNames: readonly string[] = []) {
  return {
    settings: JSON.stringify({
      world_info_settings: { world_info: { charLore: [{ name: 'character', extraBooks }] } },
    }),
    world_names: worldNames,
  };
}

function ownerWindow(
  emitter: Emitter,
  makeFirst: boolean,
  overrides: Readonly<Record<string, unknown>>,
  context: Readonly<Record<string, unknown>> = {},
): Window {
  return {
    document,
    ...helperEvents(emitter, makeFirst),
    getCurrentCharacterId: vi.fn(() => 'character.png'),
    getCurrentCharacterName: vi.fn(() => 'character'),
    getWorldbookNames: vi.fn(() => ['Primary']),
    getCharWorldbookNames: vi.fn(() => ({ primary: 'Primary', additional: [] })),
    getWorldbook: vi.fn(),
    getTavernRegexes: vi.fn(),
    replaceTavernRegexes: vi.fn(),
    createOrReplaceWorldbook: vi.fn(),
    rebindCharWorldbooks: vi.fn(),
    setCurrentCharLorebooks: vi.fn(),
    builtin: { saveSettings: vi.fn(async () => undefined) },
    ...overrides,
    SillyTavern: {
      getContext: () => ({
        getRequestHeaders: () => ({}),
        getPresetManager: () => null,
        getOneCharacter: vi.fn(async () => undefined),
        selectCharacterById: vi.fn(async () => undefined),
        reloadCurrentChat: vi.fn(async () => undefined),
        saveSettingsDebounced: vi.fn(),
        ...context,
      }),
    },
  } as unknown as Window;
}

describe('owner save confirmation with earlier asynchronous host listeners', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * A Helper debounced write that returns before SillyTavern's save finishes
   * and emits the committed book name and data.
   */
  function worldbookWrite(makeFirst: boolean, blocked: boolean) {
    const emitter = sillyTavernEmitter();
    const release = blocked ? blockEarlierListeners(emitter, 'worldinfo_updated') : () => undefined;
    const persistedData = { entries: { 1: persistedWorldbookEntry() } };
    const createOrReplaceWorldbook = vi.fn(async () => {
      setTimeout(() => { void emitter.emit('worldinfo_updated', 'Primary', persistedData); }, 0);
      return false;
    });
    const source = ownerWindow(emitter, makeFirst, {
      createOrReplaceWorldbook,
      fetch: vi.fn(async (pathname: string) => ({
        ok: true,
        json: async () => (pathname === '/api/settings/get' ? settingsResponse([], ['Primary']) : persistedData),
      })),
    });
    const bridge = createWorkshopTavernOwnerBridge(source);
    const write = () => (bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>)(
      'Primary',
      [projectedWorldbookEntry()],
      { render: 'debounced' },
      persistedData,
    );
    return { emitter, release, write, createOrReplaceWorldbook };
  }

  it('confirms a Worldbook save without an earlier listener', async () => {
    const { emitter, write } = worldbookWrite(false, false);

    await expect(write()).resolves.toBe(false);
    expect(emitter.count('worldinfo_updated')).toBe(0);
  });

  it('confirms a Worldbook save that an earlier pending listener would withhold', async () => {
    const { emitter, release, write } = worldbookWrite(true, true);

    try {
      await expect(write()).resolves.toBe(false);
      // Only the earlier listener remains once the write ends.
      expect(emitter.count('worldinfo_updated')).toBe(1);
    } finally {
      release();
    }
  });

  it('times out behind an earlier pending listener when Helper cannot deliver first', async () => {
    vi.useFakeTimers();
    const { emitter, release, write, createOrReplaceWorldbook } = worldbookWrite(false, true);

    try {
      const outcome = write().catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(HOST_WRITE_TIMEOUT_MS);
      await expect(outcome).resolves.toMatchObject({
        message: `SillyTavern Worldbook save was not confirmed after ${HOST_WRITE_TIMEOUT_MS} ms`,
      });
      expect(createOrReplaceWorldbook).toHaveBeenCalledOnce();
      expect(emitter.count('worldinfo_updated')).toBe(1);
    } finally {
      release();
    }
  });

  it('still rejects a first-delivered save event for another book', async () => {
    vi.useFakeTimers();
    const emitter = sillyTavernEmitter();
    const release = blockEarlierListeners(emitter, 'worldinfo_updated');
    const persistedData = { entries: { 1: persistedWorldbookEntry() } };
    const source = ownerWindow(emitter, true, {
      createOrReplaceWorldbook: vi.fn(async () => {
        setTimeout(() => { void emitter.emit('worldinfo_updated', 'Other', persistedData); }, 0);
        return false;
      }),
      fetch: vi.fn(async (pathname: string) => ({
        ok: true,
        json: async () => (pathname === '/api/settings/get' ? settingsResponse([], ['Primary']) : persistedData),
      })),
    });
    const bridge = createWorkshopTavernOwnerBridge(source);

    try {
      const outcome = (bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>)(
        'Primary', [projectedWorldbookEntry()], { render: 'debounced' }, persistedData,
      ).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(HOST_WRITE_TIMEOUT_MS);
      await expect(outcome).resolves.toMatchObject({ message: expect.stringContaining('was not confirmed') });
    } finally {
      release();
    }
  });

  it('confirms persisted character bindings that an earlier pending listener would withhold', async () => {
    const emitter = sillyTavernEmitter();
    const release = blockEarlierListeners(emitter, 'settings_updated');
    let pending: readonly string[] = [];
    let persisted: readonly string[] = [];
    const saveSettingsDebounced = vi.fn(() => {
      setTimeout(() => {
        persisted = pending;
        void emitter.emit('settings_updated');
      }, 0);
    });
    const fetch = vi.fn(async () => ({ ok: true, json: async () => settingsResponse(persisted) }));
    const source = ownerWindow(emitter, true, {
      fetch,
      setCurrentCharLorebooks: vi.fn((bindings: { additional: string[] }) => { pending = bindings.additional; }),
    }, { saveSettingsDebounced });
    const bridge = createWorkshopTavernOwnerBridge(source);
    const rebind = bridge.rebindWorkshopCharacterWorldbooks as (
      expectedCharacterId: string,
      expectedBindings: unknown,
      targetBindings: unknown,
    ) => Promise<void>;
    const started = performance.now();

    try {
      await rebind(
        'character.png',
        { primary: 'Primary', additional: [] },
        { primary: 'Primary', additional: ['Managed'] },
      );
      // Delivered by the save event, not by the final read at the deadline.
      expect(performance.now() - started).toBeLessThan(HOST_READ_TIMEOUT_MS);
      expect(saveSettingsDebounced).toHaveBeenCalledOnce();
      expect(emitter.count('settings_updated')).toBe(1);
    } finally {
      release();
    }
  });
});
