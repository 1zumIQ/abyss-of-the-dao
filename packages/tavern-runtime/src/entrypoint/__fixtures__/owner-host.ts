import { systemTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';

import { createSillyTavernEmitter } from '../../host-operations/__fixtures__/silly-tavern-emitter';
import { createNativeWorldbookSave } from '../../host-operations/__fixtures__/silly-tavern-world-info';

/**
 * A SillyTavern page running Tavern Helper, as the Workshop owner bridge sees
 * it. State lives in three places a test reads and changes directly:
 *
 * - `server`: what SillyTavern has persisted, served by `/api/settings/get`
 *   (the Worldbook index and `charLore`) and `/api/worldinfo/get`.
 * - `page`: the page's memory: the current character, its bindings, the
 *   Worldbook list Helper names and bindings submitted but not saved yet.
 * - `events`: Helper's event source, with the listeners registered now.
 *
 * Every host write is recorded in `writes` and every HTTP request in
 * `requests`; those logs are the side-effect contract a test asserts.
 * `hooks` replace the few host behaviours that differ between scenarios.
 */

export type HostResponse = Readonly<{ ok: boolean; status?: number; json?: () => Promise<unknown> }>;
type HostRequest = Readonly<{ pathname: string; body: unknown; signal: AbortSignal | undefined }>;
type HostWrite = Readonly<{ operation: string; args: readonly unknown[] }>;

export function jsonResponse(data: unknown): HostResponse {
  return { ok: true, status: 200, json: async () => data };
}

/**
 * How `saveSettingsDebounced` behaves: `persist` saves pending bindings and
 * announces `settings_updated`; `drop` saves nothing; `deferred` saves a
 * second later; `stale-then-deferred` first announces an older save.
 */
type SettingsSave = 'persist' | 'drop' | 'deferred' | 'stale-then-deferred';

export const SETTINGS_SAVE_DELAY_MS = 1_000;

type OwnerHostOptions = Readonly<{
  /** Adds the native editor refresh capability. */
  nativeWorldbooks?: boolean;
  /**
   * The page's clock: its debounced settings and Worldbook saves wait on it.
   * Tests pass the virtual timers they give the owner bridge.
   */
  timers?: TimerPort;
}>;

/** SillyTavern's `/api/worldinfo/edit` writes only a document carrying `entries`. */
function isValidWorldbookBody(data: unknown): boolean {
  return typeof data === 'object' && data !== null && 'entries' in data;
}

/** SillyTavern keys `charLore` by the avatar file name without its extension. */
function charLoreName(characterId: unknown): string {
  return String(characterId).replace(/\.[^.]+$/, '');
}

export function createOwnerHost(options: OwnerHostOptions = {}) {
  const timers = options.timers ?? systemTimers;
  const events = createSillyTavernEmitter();
  const server = {
    worldbooks: new Map<string, unknown>(),
    /** The persisted Worldbook index; defaults to the stored books' names. */
    worldNames: undefined as readonly string[] | undefined,
    charLore: [] as unknown[],
    /** Replaces the persisted settings JSON string, e.g. with a malformed one. */
    settingsJson: undefined as string | undefined,
  };
  const page = {
    characterId: 'character.png' as unknown,
    characterName: undefined as unknown,
    bindings: { primary: 'Primary', additional: [] as readonly string[] } as unknown,
    /** Helper's `getWorldbookNames`; undefined like a host that cannot list them. */
    listedWorldbooks: undefined as string[] | undefined,
    pendingAdditional: undefined as readonly string[] | undefined,
  };
  const requests: HostRequest[] = [];
  const writes: HostWrite[] = [];
  const hooks = {
    /** Answers a request instead of the persisted state; undefined falls through. */
    respond: undefined as ((request: HostRequest) => HostResponse | Promise<HostResponse> | undefined) | undefined,
    settingsSave: 'persist' as SettingsSave,
    /** SillyTavern's `updateWorldInfoList`; absent unless a test models it. */
    reloadWorldbookList: undefined as (() => Promise<void>) | undefined,
  };
  const record = (operation: string, ...args: unknown[]) => {
    writes.push({ operation, args });
  };

  const persistPendingBindings = () => {
    const name = charLoreName(page.characterId);
    const extraBooks = page.pendingAdditional ?? [];
    server.charLore = [...server.charLore.filter((entry) => (entry as { name?: unknown }).name !== name), { name, extraBooks }];
    void events.emit('settings_updated');
  };
  const saveSettingsDebounced = () => {
    record('saveSettingsDebounced');
    if (hooks.settingsSave === 'drop') return;
    if (hooks.settingsSave === 'persist') {
      persistPendingBindings();
      return;
    }
    if (hooks.settingsSave === 'stale-then-deferred') void events.emit('settings_updated');
    timers.setTimeout(persistPendingBindings, SETTINGS_SAVE_DELAY_MS);
  };

  // SillyTavern's worldInfoCache answers clones but stores what it is given.
  const worldInfoCache = new Map<string, unknown>();
  Object.defineProperty(worldInfoCache, 'get', {
    value: (key: string): unknown => structuredClone(Map.prototype.get.call(worldInfoCache, key)),
  });
  // SillyTavern's loadWorldInfo checks the cache before its request and caches
  // the very document it returns when the response arrives.
  const loadWorldInfo = async (name: string) => {
    if (worldInfoCache.has(name)) return worldInfoCache.get(name);
    const response = await (window.fetch as typeof fetch)('/api/worldinfo/get', {
      method: 'POST', body: JSON.stringify({ name }),
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    worldInfoCache.set(name, data);
    return data;
  };
  const saveWorldInfo = createNativeWorldbookSave({
    cache: worldInfoCache,
    fetch: (pathname, init) => (window.fetch as typeof fetch)(pathname, init),
    emit: events.emit,
    timers,
  });
  const context: Record<string, unknown> = {
    eventSource: { emit: events.emit },
    loadWorldInfo,
    getRequestHeaders: () => ({}),
    getPresetManager: () => null,
    getOneCharacter: async () => undefined,
    selectCharacterById: async () => undefined,
    reloadCurrentChat: async () => undefined,
    saveSettingsDebounced,
    get updateWorldInfoList() {
      return hooks.reloadWorldbookList;
    },
    ...(options.nativeWorldbooks ? {
      saveWorldInfo: () => { throw new Error('Unexpected shared save queue call'); },
      reloadWorldInfoEditor: (name: string) => {
        record('reloadWorldInfoEditor', name);
      },
    } : {}),
  };

  /** The persisted state SillyTavern answers a request with. */
  const persisted = (request: HostRequest): unknown => {
    if (request.pathname === '/api/settings/get') return {
      settings: server.settingsJson ?? JSON.stringify({ world_info_settings: { world_info: { charLore: server.charLore } } }),
      world_names: server.worldNames ?? [...server.worldbooks.keys()],
    };
    if (request.pathname === '/api/worldinfo/edit') {
      const { name, data } = request.body as { name: string; data: unknown };
      if (!isValidWorldbookBody(data)) return { ok: false };
      server.worldbooks.set(name, structuredClone(data));
      return { ok: true };
    }
    if (request.pathname === '/api/worldinfo/get') {
      // Each response body parses into a new document.
      return structuredClone(server.worldbooks.get((request.body as { name: string }).name) ?? null);
    }
    throw new TypeError(`Unexpected test request: ${request.pathname}`);
  };

  const window: Record<string, unknown> = {
    document,
    fetch: async (pathname: string, init?: RequestInit) => {
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      const request: HostRequest = { pathname, body, signal: init?.signal ?? undefined };
      requests.push(request);
      if (pathname === '/api/worldinfo/edit') {
        const { name, data } = body as { name: string; data: unknown };
        record('editWorldbook', name, data);
      }
      const answer = hooks.respond?.(request);
      if (answer) return answer;
      // SillyTavern's edit route refuses a document without entries before it writes.
      if (pathname === '/api/worldinfo/edit' && !isValidWorldbookBody((body as { data?: unknown }).data)) {
        return { ok: false, status: 400 };
      }
      return jsonResponse(persisted(request));
    },
    eventOn: events.on,
    eventRemoveListener: events.removeListener,
    getCurrentCharacterId: () => page.characterId,
    getCurrentCharacterName: () => page.characterName,
    getWorldbookNames: () => page.listedWorldbooks && [...page.listedWorldbooks],
    getCharWorldbookNames: () => page.bindings,
    getWorldbook: () => undefined,
    getTavernRegexes: () => undefined,
    rebindCharWorldbooks: () => undefined,
    // Tavern Helper binds only books SillyTavern's list names; the host
    // keeps the distinct, non-empty set it reads back.
    setCurrentCharLorebooks: (bindings: Readonly<{ additional: readonly string[] }>) => {
      record('setCurrentCharLorebooks', bindings);
      const listed = page.listedWorldbooks;
      const unlisted = listed ? bindings.additional.filter((name) => !listed.includes(name)) : [];
      if (unlisted.length > 0) throw new Error(`Worldbooks were not found: ${unlisted.join(', ')}`);
      page.pendingAdditional = [...new Set(bindings.additional.filter((name) => name !== ''))];
    },
    builtin: {
      saveSettings: async () => {
        record('saveSettings');
      },
    },
    SillyTavern: { getContext: () => context },
  };

  return {
    window: window as unknown as Window,
    /** The same window as a record, to add, replace or delete host functions. */
    globals: window,
    loadWorldInfoModule: async () => ({ loadWorldInfo, worldInfoCache }),
    /** SillyTavern's loadWorldInfo, as the page's World Info editor calls it. */
    loadWorldInfo,
    /** SillyTavern's saveWorldInfo, as the page's World Info editor calls it. */
    saveWorldInfo,
    worldInfoCache,
    context,
    events,
    server,
    page,
    hooks,
    requests,
    writes,
    persisted,
    /** The recorded writes of one host operation, as their arguments. */
    writesOf(operation: string): (readonly unknown[])[] {
      return writes.filter((write) => write.operation === operation).map((write) => write.args);
    },
    requestPaths(): string[] {
      return requests.map((request) => request.pathname);
    },
    /** The additional bindings SillyTavern has saved for the current character. */
    persistedAdditional(): unknown {
      const name = charLoreName(page.characterId);
      return (server.charLore.find((entry) => (entry as { name?: unknown }).name === name) as { extraBooks?: unknown } | undefined)
        ?.extraBooks;
    },
    setPersistedAdditional(extraBooks: readonly string[]): void {
      server.charLore = [{ name: charLoreName(page.characterId), extraBooks }];
    },
  };
}

export type OwnerHost = ReturnType<typeof createOwnerHost>;
