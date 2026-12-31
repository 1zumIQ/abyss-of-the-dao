import type { HostEventListener, HostEventSource } from './events';
import {
  callContextFunction,
  callWindowFunction,
  hostCapabilityUnavailable,
  requestWorldbookEditorReload,
  requireHostFunction,
  showTavernToast,
} from './host-function';
import {
  findSillyTavern,
  findSillyTavernContext,
  findTavernHelper,
  findTavernHttpWindow,
  nativeTavernEvents,
  readSillyTavernContext,
} from './host-window';
import { postTavern, postTavernJson, type TavernResponseObserver } from './http';
import { isHostRecord, readProperty } from './values';
import {
  checkWorldbookCache,
  loadActiveWorldInfoModule,
  loadWorldbookDeletion,
  observeNativeSaves,
  loadWorldInfoModule,
  persistWorldbook,
  type QueuedEditCoverage,
  type WorldbookCacheChecker,
  type WorldbookSaveOptions,
  type WorldInfoModuleLoader,
} from './worldbook-persistence';

export type { TavernBodyProgress, TavernResponseObserver } from './http';

/** SillyTavern context members a frame operation uses; `extensionPrompts` is a record, the rest are functions. */
const CONTEXT_MEMBERS = [
  'getRequestHeaders', 'reloadCurrentChat', 'saveSettingsDebounced',
  'getOneCharacter', 'reloadWorldInfoEditor', 'loadWorldInfo',
  'setExtensionPrompt', 'extensionPrompts', 'getCurrentChatId', 'updateWorldInfoList',
] as const;
type TavernContextMember = typeof CONTEXT_MEMBERS[number];
/** Tavern Helper functions projected into the script frame. */
type TavernHelperFunction =
  | 'getCurrentCharacterId' | 'getCurrentCharacterName' | 'getCharWorldbookNames' | 'getWorldbookNames'
  | 'setCurrentCharLorebooks' | 'deleteWorldbook' | 'eventOn' | 'eventMakeFirst'
  | 'eventRemoveListener'
  | 'getScriptTrees' | 'replaceScriptTrees' | 'getButtonEvent' | 'getTavernHelperVersion';
export type TavernFrameCapability = 'fetch' | 'worldinfo_entries_loaded' | TavernContextMember | TavernHelperFunction;

type TavernRequestOptions = Readonly<{ signal?: AbortSignal; onResponse?: TavernResponseObserver }>;
/**
 * `onSubmissionStarted` runs once, immediately before the host call that may
 * commit; a failure before it proves nothing was submitted.
 */
type TavernSubmitOptions = Readonly<{ onSubmissionStarted?: () => void }>;
type TavernScriptScope = 'character' | 'global' | 'preset';
type TavernPresetManagerState =
  /** No `getPresetManager`, a manager that is not a record, or one without `getSelectedPresetName`. */
  | Readonly<{ status: 'unavailable' }>
  /** `getPresetManager()` returned null or undefined. */
  | Readonly<{ status: 'none' }>
  | Readonly<{
    status: 'present';
    apiId: unknown;
    selectedName: unknown;
    /** `readPresetExtensionField({ path })` on the manager, or null when it has none. */
    readExtensionField: ((path: string) => unknown) | null;
  }>;
/** `getOneCharacter` from one getContext(), bound to that context. */
type TavernCharacterRefreshState =
  | Readonly<{ status: 'no-context' }>
  | Readonly<{ status: 'unavailable' }>
  | Readonly<{ status: 'present'; refresh: (avatar: string) => unknown }>;
type SlashCommandRegistration = 'registered' | 'unavailable' | 'not-registered';
type TavernSlashCommand = Readonly<{ name: string; callback: () => string; helpString: string }>;

/**
 * The named host operations of one script frame. It applies no policy: no
 * deadlines, fences or conflict checks. Every host function is looked up when
 * its operation runs; a missing one throws `host-capability-unavailable`, so a
 * caller that needs its own error probes with `has` first. Results are host
 * data, which the caller validates.
 */
export interface TavernFrame {
  /** The frame window, for DOM reads and realm-correct structuredClone only. */
  readonly window: Window;
  /** The real page window shared by cooperating runners. */
  readonly ownerWindow: Window;
  /** Native parent subscriptions when supported, otherwise removable Helper subscriptions. */
  readonly ownerEvents: HostEventSource;
  /**
   * Like `ownerEvents`, preferring native `makeFirst` (then Helper `eventMakeFirst`,
   * then `eventOn`) so synchronous acknowledgement observers survive runner teardown
   * and run before earlier asynchronous extension listeners.
   */
  readonly ownerFirstEvents: HostEventSource;
  /** A context member throws TypeError('SillyTavern context is unavailable') without a context. */
  has(capability: TavernFrameCapability): boolean;

  // SillyTavern memory: synchronous, one getContext() per call.
  readCharacters(): Readonly<{ characterId: unknown; characters: unknown }>;
  readChat(): Readonly<{ characterId: unknown; chat: unknown }>;
  readCurrentChatId(): unknown;
  readExtensionSettings(): unknown;
  readPresetManager(): TavernPresetManagerState;
  writeExtensionPrompt(key: string, text: string, position: number, depth: number, scan: boolean): void;
  removeExtensionPrompt(key: string): void;
  /** Reads the context once; a missing context is a state, and a throwing `getContext` propagates. */
  readCharacterRefresh(): TavernCharacterRefreshState;
  /** Re-renders the current chat from storage; SillyTavern emits `chat_id_changed` while it does. */
  reloadChat(): Promise<void>;
  /** The active script's in-memory renderer and the event the scoped Regex panel listens for. */
  readChatRenderer(script: unknown): Readonly<{
    redisplay(): unknown;
    notify(chatId: unknown): unknown;
  }> | undefined;
  scheduleSettingsSave(): void;
  loadWorldbookDeletion(name: string): ReturnType<typeof loadWorldbookDeletion>;
  observeNativeSaves(coversQueuedScripts?: QueuedEditCoverage): ReturnType<typeof observeNativeSaves>;
  /** Read from the same active World Info module at submission, after any intervening saves. */
  loadCharacterBindings(): Promise<Readonly<{
    rows(): unknown;
    nativeSetter(): Readonly<{
      menuType: unknown;
      worldNames: unknown;
      set(key: string, names: readonly string[]): unknown;
    }> | undefined;
  }>>;
  /** SillyTavern's cached Worldbook load; it cannot be aborted. */
  loadWorldbook(name: string): Promise<unknown>;
  /**
   * SillyTavern's `updateWorldInfoList`: reloads the Worldbook list this page
   * keeps in memory, which `getWorldbookNames` and Tavern Helper's binding and
   * deletion checks read, from persistence. It cannot be aborted.
   */
  reloadWorldbookNames(): Promise<void>;
  /** Read-only check of the active World Info cache against a preflight document. */
  checkWorldbookCache(name: string, checkCached: WorldbookCacheChecker, signal?: AbortSignal): Promise<void>;
  /** Saves a native Worldbook document and waits for its own persistence acknowledgement. */
  saveWorldbook(name: string, data: unknown, submit: WorldbookSaveOptions): Promise<void>;
  /** Best effort: never throws or rejects. */
  requestWorldbookEditorReload(name: string): void;

  // Tavern Helper frame functions, called with the frame as `this`.
  readTavernHelperVersion(): unknown;
  readCurrentCharacterId(): unknown;
  readCurrentCharacterName(): unknown;
  /** The current character's bindings. */
  readCharacterWorldbooks(): unknown;
  readWorldbookNames(): unknown;
  /** Compatibility path through Tavern Helper's `setCurrentCharLorebooks`. */
  setCharacterAdditionalWorldbooks(names: readonly string[], submit?: TavernSubmitOptions): Promise<void>;
  /** `deleteWorldbook`, resolving with its raw result (`true` once SillyTavern deleted the file). */
  deleteWorldbook(name: string, submit?: TavernSubmitOptions): Promise<unknown>;
  readScriptTrees(scope: TavernScriptScope): unknown;
  replaceCharacterScriptTrees(trees: unknown): unknown;
  /** `eventOn` and `eventRemoveListener` are looked up at subscribe; the listener is registered unwrapped. */
  readonly events: HostEventSource;
  releaseEventListener(event: string, listener: HostEventListener): void;
  readButtonEvent(buttonName: string): unknown;

  // SillyTavern globals.
  registerSlashCommand(command: TavernSlashCommand): SlashCommandRegistration;
  toast(level: 'error' | 'warning' | 'success', message: string, title: string, options: Readonly<Record<string, unknown>>): void;

  // SillyTavern HTTP API through the Tavern page's fetch; see findTavernHttpWindow.
  fetchCharacters(options?: TavernRequestOptions): Promise<unknown>;
  fetchCharacter(avatar: string, options?: TavernRequestOptions): Promise<unknown>;
  mergeCharacterAttributes(
    avatar: string,
    data: Readonly<Record<string, unknown>>,
    submit?: TavernSubmitOptions,
  ): Promise<void>;
  fetchSettings(options?: TavernRequestOptions): Promise<unknown>;
  /** Reads the context before it returns, so a missing context throws instead of rejecting. */
  fetchWorldbook(name: string, options?: TavernRequestOptions): Promise<unknown>;
}

type PropertyReader = (value: unknown, key: string) => unknown;

const readLive: PropertyReader = (value, key) => (value as Record<string, unknown>)[key];

const UNAVAILABLE = Object.freeze({ status: 'unavailable' as const });
const NONE = Object.freeze({ status: 'none' as const });
const NO_CONTEXT = Object.freeze({ status: 'no-context' as const });

function readPresetManagerState(context: Record<string, unknown>, read: PropertyReader): TavernPresetManagerState {
  const getPresetManager = read(context, 'getPresetManager');
  if (typeof getPresetManager !== 'function') return UNAVAILABLE;
  const manager: unknown = getPresetManager.call(context);
  if (manager === null || manager === undefined) return NONE;
  if (!isHostRecord(manager)) return UNAVAILABLE;
  const getSelectedPresetName = read(manager, 'getSelectedPresetName');
  if (typeof getSelectedPresetName !== 'function') return UNAVAILABLE;
  const apiId = read(manager, 'apiId');
  const selectedName: unknown = getSelectedPresetName.call(manager);
  // Each field read looks the host function up again, like every frame operation.
  const readExtensionField = (path: string): unknown => {
    const readField = read(manager, 'readPresetExtensionField');
    if (typeof readField !== 'function') throw hostCapabilityUnavailable('readPresetExtensionField');
    return readField.call(manager, { path }) as unknown;
  };
  return Object.freeze({
    status: 'present' as const,
    apiId,
    selectedName,
    readExtensionField: typeof read(manager, 'readPresetExtensionField') === 'function' ? readExtensionField : null,
  });
}

function isObjectLike(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

const contextMembers: ReadonlySet<string> = new Set(CONTEXT_MEMBERS);

/**
 * The exact URL of the `script.js` module the page loaded, query included:
 * importing it returns the evaluated module instead of running it again.
 */
export function findSillyTavernScriptUrl(owner: Window): string | undefined {
  const entry = new URL('script.js', owner.document.baseURI);
  return Array.from(owner.document.scripts).find((script) => {
    if (script.type !== 'module' || script.src === '') return false;
    const source = new URL(script.src);
    return source.origin === entry.origin && source.pathname === entry.pathname;
  })?.src;
}

/** Binds the named host operations to one script frame; nothing is looked up until an operation runs. */
export function connectTavernFrame(
  frameWindow: Window, loadWorldInfo: WorldInfoModuleLoader = loadWorldInfoModule,
): TavernFrame {
  const frame = frameWindow as Window & Record<string, unknown>;
  const owner = findTavernHttpWindow(frameWindow);
  const context = () => readSillyTavernContext(owner);
  const callContext = (name: TavernContextMember, ...args: unknown[]): unknown => (
    callContextFunction(owner, name, ...args)
  );
  const callFrame = (name: TavernHelperFunction, ...args: unknown[]): unknown => (
    callWindowFunction(frameWindow, name, ...args)
  );
  const submitFrame = async (
    name: TavernHelperFunction,
    submit: TavernSubmitOptions | undefined,
    ...args: unknown[]
  ): Promise<unknown> => {
    const write = requireHostFunction(frame, name);
    submit?.onSubmissionStarted?.();
    return await write.call(frameWindow, ...args);
  };

  /** Registers the listener unwrapped; Helper removes either registration by listener identity. */
  const subscribeFrameEvent = (
    subscribe: 'eventOn' | 'eventMakeFirst',
    event: string,
    listener: HostEventListener,
  ): (() => void) => {
    const on = requireHostFunction(frame, subscribe);
    const removeListener = requireHostFunction(frame, 'eventRemoveListener');
    on.call(frameWindow, event, listener);
    return () => { removeListener.call(frameWindow, event, listener); };
  };

  const events: HostEventSource = (event, listener) => subscribeFrameEvent('eventOn', event, listener);
  const firstEvents: HostEventSource = (event, listener) => subscribeFrameEvent(
    typeof frame.eventMakeFirst === 'function' ? 'eventMakeFirst' : 'eventOn',
    event,
    listener,
  );
  return Object.freeze({
    window: frameWindow,
    ownerWindow: owner,
    get ownerEvents() { return nativeTavernEvents(findSillyTavernContext(owner)) ?? events; },
    get ownerFirstEvents() { return nativeTavernEvents(findSillyTavernContext(owner), true) ?? firstEvents; },
    has: (capability: TavernFrameCapability) => {
      if (capability === 'worldinfo_entries_loaded') {
        const events = findSillyTavernContext(owner)?.eventTypes;
        return isHostRecord(events) && events.WORLDINFO_ENTRIES_LOADED === capability;
      }
      if (capability === 'fetch') return typeof Reflect.get(owner, 'fetch') === 'function';
      if (contextMembers.has(capability)) {
        const value = context()[capability];
        return capability === 'extensionPrompts' ? isHostRecord(value) : typeof value === 'function';
      }
      return typeof frame[capability] === 'function';
    },

    readCharacters: () => {
      const current = context();
      return Object.freeze({ characterId: current.characterId, characters: current.characters });
    },
    readChat: () => {
      const current = context();
      return Object.freeze({ characterId: current.characterId, chat: current.chat });
    },
    readCurrentChatId: () => callContext('getCurrentChatId'),
    readExtensionSettings: () => context().extensionSettings,
    readPresetManager: () => readPresetManagerState(context(), readLive),
    writeExtensionPrompt: (key: string, text: string, position: number, depth: number, scan: boolean) => {
      callContext('setExtensionPrompt', key, text, position, depth, scan);
    },
    removeExtensionPrompt: (key: string) => {
      const prompts = context().extensionPrompts;
      if (!isHostRecord(prompts)) throw hostCapabilityUnavailable('extensionPrompts');
      Reflect.deleteProperty(prompts, key);
    },
    readCharacterRefresh: (): TavernCharacterRefreshState => {
      const current = findSillyTavernContext(frameWindow);
      if (current === null) return NO_CONTEXT;
      const refresh = current.getOneCharacter;
      return typeof refresh === 'function'
        ? Object.freeze({ status: 'present' as const, refresh: (refresh as (avatar: string) => unknown).bind(current) })
        : UNAVAILABLE;
    },
    reloadChat: async () => {
      await callContext('reloadCurrentChat');
    },
    readChatRenderer: (script: unknown) => {
      if (!isHostRecord(script) || typeof script.redisplayChat !== 'function' || !Array.isArray(script.chat)) return;
      const current = context();
      const events = script.eventSource;
      if (script.chat !== current.chat || events !== current.eventSource || !isHostRecord(events) || typeof events.emit !== 'function') return;
      // SillyTavern can show only the tail of a long chat. Preserve that slice.
      const first = owner.document.querySelector('#chat > .mes[mesid]')?.getAttribute('mesid');
      const startIndex = first ? Number(first) : -1;
      if (!Number.isInteger(startIndex) || startIndex < 0 || startIndex >= script.chat.length) return;
      return {
        redisplay: () => requireHostFunction(script, 'redisplayChat')({ startIndex, fade: false }),
        notify: (chatId: unknown) => requireHostFunction(events, 'emit').call(events, 'chat_id_changed', chatId),
      };
    },
    loadWorldbookDeletion: (name: string) => loadWorldbookDeletion(owner, context(), loadWorldInfo, name),
    observeNativeSaves: (coversQueuedScripts?: QueuedEditCoverage) => observeNativeSaves(owner, context(), coversQueuedScripts),
    loadCharacterBindings: async () => {
      const module = await loadActiveWorldInfoModule(owner, context(), loadWorldInfo);
      return {
        rows: () => {
          if (!isHostRecord(module.world_info)) throw hostCapabilityUnavailable('World Info settings');
          const rows = module.world_info.charLore;
          return rows === undefined ? [] : rows;
        },
        nativeSetter: () => {
          const set = module.charSetAuxWorlds;
          if (typeof set !== 'function') return undefined;
          return {
            menuType: context().menuType,
            worldNames: module.world_names,
            set: (key: string, names: readonly string[]): unknown => set.call(module, key, names),
          };
        },
      };
    },
    scheduleSettingsSave: () => {
      callContext('saveSettingsDebounced');
    },
    loadWorldbook: async (name: string) => callContext('loadWorldInfo', name),
    reloadWorldbookNames: async () => {
      await callContext('updateWorldInfoList');
    },
    checkWorldbookCache: async (name: string, checkCached: WorldbookCacheChecker, signal?: AbortSignal) => {
      await checkWorldbookCache(owner, context(), loadWorldInfo, name, checkCached, signal);
    },
    saveWorldbook: async (name: string, data: unknown, submit: WorldbookSaveOptions) => {
      await persistWorldbook(owner, context(), loadWorldInfo, name, data, submit);
    },
    requestWorldbookEditorReload: (name: string) => {
      requestWorldbookEditorReload(owner, name);
    },

    readTavernHelperVersion: () => callFrame('getTavernHelperVersion'),
    readCurrentCharacterId: () => callFrame('getCurrentCharacterId'),
    readCurrentCharacterName: () => callFrame('getCurrentCharacterName'),
    readCharacterWorldbooks: () => callFrame('getCharWorldbookNames', 'current'),
    readWorldbookNames: () => callFrame('getWorldbookNames'),
    setCharacterAdditionalWorldbooks: async (names: readonly string[], submit?: TavernSubmitOptions) => {
      await submitFrame('setCurrentCharLorebooks', submit, { additional: names });
    },
    deleteWorldbook: (name: string, submit?: TavernSubmitOptions) => submitFrame('deleteWorldbook', submit, name),
    readScriptTrees: (scope: TavernScriptScope) => callFrame('getScriptTrees', { type: scope }),
    replaceCharacterScriptTrees: (trees: unknown) => callFrame('replaceScriptTrees', trees, { type: 'character' }),
    events,
    releaseEventListener: (event: string, listener: HostEventListener) => {
      callFrame('eventRemoveListener', event, listener);
    },
    readButtonEvent: (buttonName: string) => callFrame('getButtonEvent', buttonName),

    registerSlashCommand: (command: TavernSlashCommand): SlashCommandRegistration => {
      const sillyTavern = findSillyTavern(frameWindow);
      if (sillyTavern === null) return 'unavailable';
      const commandsApi = sillyTavern.SlashCommandParser ? sillyTavern : findSillyTavernContext(frameWindow);
      const parser: unknown = commandsApi?.SlashCommandParser;
      const commandFactory: unknown = commandsApi?.SlashCommand;
      if (!isObjectLike(parser) || !isObjectLike(commandFactory)) return 'unavailable';
      const commands: unknown = Reflect.get(parser, 'commands');
      const addCommandObject: unknown = Reflect.get(parser, 'addCommandObject');
      const fromProps: unknown = Reflect.get(commandFactory, 'fromProps');
      if (
        typeof commands !== 'object'
        || commands === null
        || typeof addCommandObject !== 'function'
        || typeof fromProps !== 'function'
      ) return 'unavailable';
      const created: unknown = fromProps.call(commandFactory, command);
      if (!isObjectLike(created)) return 'unavailable';
      addCommandObject.call(parser, created);
      const registered: unknown = Reflect.get(parser, 'commands');
      return isObjectLike(registered) && Reflect.get(registered, command.name) === created
        ? 'registered'
        : 'not-registered';
    },
    toast: (level: 'error' | 'warning' | 'success', message: string, title: string, options: Readonly<Record<string, unknown>>) => {
      showTavernToast(frameWindow, level, message, title, options);
    },

    fetchCharacters: (options?: TavernRequestOptions) => postTavernJson(
      owner, context(), '/api/characters/all', {}, options?.signal, options?.onResponse,
    ),
    fetchCharacter: async (avatar: string, options?: TavernRequestOptions) => postTavernJson(
      owner, context(), '/api/characters/get', { avatar_url: avatar }, options?.signal, options?.onResponse,
    ),
    mergeCharacterAttributes: async (
      avatar: string,
      data: Readonly<Record<string, unknown>>,
      submit?: TavernSubmitOptions,
    ) => {
      let finish: ((confirmed: boolean) => void) | undefined;
      try {
        await postTavern(owner, context(), '/api/characters/merge-attributes', { avatar, data }, undefined, () => {
          const saves = observeNativeSaves(owner, context());
          saves.assertCharacterIdle?.(avatar);
          submit?.onSubmissionStarted?.();
          finish = saves.beginCharacterMerge?.(avatar);
        });
        finish?.(true);
      } catch (cause) {
        finish?.(false);
        throw cause;
      }
    },
    fetchSettings: async (options?: TavernRequestOptions) => postTavernJson(
      owner, context(), '/api/settings/get', {}, options?.signal, options?.onResponse,
    ),
    fetchWorldbook: (name: string, options?: TavernRequestOptions) => postTavernJson(
      owner, context(), '/api/worldinfo/get', { name }, options?.signal, options?.onResponse,
    ),
  });
}

type TavernMemorySnapshot = Readonly<{
  characterId: unknown;
  characters: unknown;
  chat: unknown;
  /** The context's extension settings, named apart from the host member consumers may not read. */
  settings: unknown;
  /** Reads the snapshot's context; it calls no further getContext(). */
  readPresetManager(): TavernPresetManagerState;
}>;

/**
 * SillyTavern memory for synchronous diagnostics, from exactly one
 * getContext(), or null without a context. A throwing getter reads as absent;
 * a throwing getContext propagates.
 */
export function snapshotTavernMemory(sourceWindow: Window): TavernMemorySnapshot | null {
  const context = findSillyTavernContext(sourceWindow);
  if (context === null) return null;
  return Object.freeze({
    characterId: readProperty(context, 'characterId'),
    characters: readProperty(context, 'characters'),
    chat: readProperty(context, 'chat'),
    settings: readProperty(context, 'extensionSettings'),
    readPresetManager: () => readPresetManagerState(context, readProperty),
  });
}

/** The window's Tavern Helper versions for diagnostics; never throws. */
export function readTavernVersions(sourceWindow: Window): Readonly<{
  helperAvailable: boolean;
  sillyTavernVersion: string | undefined;
  jsSlashRunnerVersion: string | undefined;
}> {
  let helper: Record<string, unknown> | null;
  try {
    helper = findTavernHelper(sourceWindow);
  } catch {
    helper = null;
  }
  const readVersion = (name: string): string | undefined => {
    try {
      const read = helper?.[name];
      const version: unknown = typeof read === 'function' ? read.call(helper) : undefined;
      return typeof version === 'string' ? version : undefined;
    } catch {
      // An unknown version is reported as such.
      return undefined;
    }
  };
  return Object.freeze({
    helperAvailable: helper !== null,
    sillyTavernVersion: readVersion('getTavernVersion'),
    jsSlashRunnerVersion: readVersion('getTavernHelperVersion'),
  });
}

/** `streamingProcessor.messageId` from the window's SillyTavern context, as host data. Host errors propagate. */
export function readTavernStreamingMessageId(sourceWindow: Window): unknown {
  const processor: unknown = findSillyTavernContext(sourceWindow)?.streamingProcessor;
  return typeof processor === 'object' && processor !== null
    ? (processor as { messageId?: unknown }).messageId
    : undefined;
}
