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

type Listener = (...args: unknown[]) => unknown;

/** Tavern Helper's `eventOn` and `eventRemoveListener` over one listener registry. */
function createTavernEvents() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    eventOn(event: string, listener: Listener): void {
      listeners.set(event, (listeners.get(event) ?? new Set()).add(listener));
    },
    eventRemoveListener(event: string, listener: Listener): void {
      listeners.get(event)?.delete(listener);
    },
    /** Delivers an event to the listeners registered now and returns their results. */
    emit(event: string, ...args: unknown[]): unknown[] {
      return [...listeners.get(event) ?? []].map((listener) => listener(...args));
    },
    listening(event: string): number {
      return listeners.get(event)?.size ?? 0;
    },
    /** Events that still have a listener. */
    subscribed(): string[] {
      return [...listeners].filter(([, registered]) => registered.size > 0).map(([event]) => event);
    },
  };
}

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
  /** Adds SillyTavern's own `loadWorldInfo`, `saveWorldInfo` and `reloadWorldInfoEditor`. */
  nativeWorldbooks?: boolean;
}>;

/** SillyTavern keys `charLore` by the avatar file name without its extension. */
function charLoreName(characterId: unknown): string {
  return String(characterId).replace(/\.[^.]+$/, '');
}

export function createOwnerHost(options: OwnerHostOptions = {}) {
  const events = createTavernEvents();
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
    /** Helper's `createOrReplaceWorldbook` effect after it is recorded. */
    writeWorldbook: ((_name: string, _entries: readonly unknown[]): unknown => false),
    /** SillyTavern's `saveWorldInfo` effect after it is recorded. */
    saveWorldbook: (name: string, data: unknown): void => {
      server.worldbooks.set(name, data);
      events.emit('worldinfo_updated', name, data);
    },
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
    events.emit('settings_updated');
  };
  const saveSettingsDebounced = () => {
    record('saveSettingsDebounced');
    if (hooks.settingsSave === 'drop') return;
    if (hooks.settingsSave === 'persist') {
      persistPendingBindings();
      return;
    }
    if (hooks.settingsSave === 'stale-then-deferred') events.emit('settings_updated');
    setTimeout(persistPendingBindings, SETTINGS_SAVE_DELAY_MS);
  };

  const context: Record<string, unknown> = {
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
      loadWorldInfo: async (name: string) => server.worldbooks.get(name) ?? null,
      saveWorldInfo: async (name: string, data: unknown) => {
        record('saveWorldInfo', name, data);
        hooks.saveWorldbook(name, data);
      },
      reloadWorldInfoEditor: (name: string) => {
        record('reloadWorldInfoEditor', name);
      },
    } : {}),
  };

  const settingsDocument = () => ({
    settings: server.settingsJson ?? JSON.stringify({ world_info_settings: { world_info: { charLore: server.charLore } } }),
    world_names: server.worldNames ?? [...server.worldbooks.keys()],
  });

  /** The persisted state SillyTavern answers a request with. */
  const persisted = (request: HostRequest): unknown => {
    if (request.pathname === '/api/settings/get') return settingsDocument();
    if (request.pathname === '/api/worldinfo/get') {
      return server.worldbooks.get((request.body as { name: string }).name) ?? null;
    }
    throw new TypeError(`Unexpected test request: ${request.pathname}`);
  };

  const window: Record<string, unknown> = {
    document,
    fetch: async (pathname: string, init?: RequestInit) => {
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      const request: HostRequest = { pathname, body, signal: init?.signal ?? undefined };
      requests.push(request);
      const answer = hooks.respond?.(request);
      return answer ?? jsonResponse(persisted(request));
    },
    eventOn: events.eventOn,
    eventRemoveListener: events.eventRemoveListener,
    getCurrentCharacterId: () => page.characterId,
    getCurrentCharacterName: () => page.characterName,
    getWorldbookNames: () => page.listedWorldbooks && [...page.listedWorldbooks],
    getCharWorldbookNames: () => page.bindings,
    getWorldbook: () => undefined,
    getTavernRegexes: () => undefined,
    createOrReplaceWorldbook: async (name: string, entries: readonly unknown[], writeOptions: unknown) => {
      record('createOrReplaceWorldbook', name, entries, writeOptions);
      return hooks.writeWorldbook(name, entries);
    },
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
    context,
    events,
    server,
    page,
    hooks,
    requests,
    writes,
    persisted,
    settingsDocument,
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
