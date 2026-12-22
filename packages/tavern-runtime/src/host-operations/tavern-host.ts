import { runScopedHostRead, waitForHostState, withHostReadDeadline, withHostWriteDeadline } from './deadline';
import { WorkshopTavernHostError } from './errors';
import { subscribeHostEvent, type HostEventListener } from './events';
import {
  callContextFunction,
  callWindowFunction,
  hostCapabilityUnavailable,
  requestWorldbookEditorReload,
  requireHostFunction,
  showTavernToast,
} from './host-function';
import { findTavernOwnerWindow, findTavernHelper, readSillyTavernContext } from './host-window';
import { postTavernJson } from './http';
import { isTavernGenerating, startNativeReply, type NativeReply, type NativeReplyRequest } from './native-reply';
import type { HostOperationScope } from './scope';
import { isHostRecord } from './values';

export type TavernHostOptions = Readonly<{
  /** The wait for one host read; the kernel's read deadline by default. */
  readTimeoutMs?: number;
  /** The wait for one submitted write; the kernel's write deadline by default. */
  writeTimeoutMs?: number;
}>;

/** Overrides the host's deadline for one bounded read or write. */
export type HostCallOptions = Readonly<{ timeoutMs?: number }>;
type MvuWaitOptions = HostCallOptions & { readonly assertTarget?: () => void };

/** The current chat as SillyTavern holds it in memory; values are live host data. */
export type TavernChatState = Readonly<{
  chatId: unknown;
  characterId: unknown;
  groupId: unknown;
  characters: unknown;
  chat: unknown;
  chatMetadata: unknown;
}>;

export type TavernChatFile = Readonly<{ characterName: string; chatId: string; avatar: string }>;

export type TavernCharacterWorldbooks = Readonly<{ primary: string | null; additional: readonly string[] }>;

/**
 * The Tavern host one script frame works with. Each call is one named host
 * operation: reads run under a read deadline and end with their scope; writes
 * are never aborted and are bounded only by the caller's wait. Results are
 * host data, which the caller validates and projects.
 */
export interface TavernHost {
  /** The outer Tavern window, whose storage and locks every script frame shares. */
  readonly window: Window;
  readChatState(): TavernChatState;
  /** The message this script frame renders. */
  readCurrentMessageId(): unknown;
  /** Replaces one in-memory chat slot; the next chat save persists it. */
  replaceChatMessage(index: number, message: unknown): void;
  updateChatMetadata(update: (live: Record<string, unknown>) => void): void;
  readGlobalWorldbookNames(): unknown;
  readCharacterWorldbookNames(): unknown;
  /** Observes chat changes for as long as `scope` lasts. */
  onChatChanged(scope: HostOperationScope, listener: () => void): void;

  readChatFile(scope: HostOperationScope, chat: TavernChatFile, options?: HostCallOptions): Promise<unknown>;
  readSettings(scope: HostOperationScope, options?: HostCallOptions): Promise<unknown>;
  readWorldbook(scope: HostOperationScope, name: string, options?: HostCallOptions): Promise<unknown>;
  /** Whether SillyTavern has connected to its selected API; it silently generates nothing until then. */
  isConnected(): boolean;
  /** Whether SillyTavern is generating in the current chat. */
  isGenerating(): boolean;
  /**
   * Has SillyTavern generate, process and save the chat's next reply as an
   * ordinary turn, once a running one ends. A reply that is stopped, fails or
   * does not validate leaves the chat. Without a deadline by default; ending
   * the scope stops the turn and settles once Tavern has.
   */
  generateReply(scope: HostOperationScope, request: NativeReplyRequest, options?: HostCallOptions): Promise<void>;
  /**
   * MVU's command validation for this frame. Its listener validates the given
   * copies in place and removes accepted commands; nothing is persisted.
   */
  validateMvuCommands(
    scope: HostOperationScope,
    variables: unknown,
    commands: unknown[],
    options?: HostCallOptions,
  ): Promise<void>;

  /**
   * Waits until MVU has initialized for the current page. MVU registers its
   * receive listener during initialization, so a reply it must process is
   * created only after this; a reload restarts that initialization.
   */
  waitForMvu(scope: HostOperationScope, options?: MvuWaitOptions): Promise<void>;

  /** Creates an empty worldbook; false when the name already exists. */
  createWorldbook(scope: HostOperationScope, name: string, options?: HostCallOptions): Promise<boolean>;
  /** Saves at once through the native writer, then refreshes an open editor. */
  saveWorldbook(scope: HostOperationScope, name: string, data: unknown, options?: HostCallOptions): Promise<void>;
  setChatWorldbook(scope: HostOperationScope, name: string | null, options?: HostCallOptions): Promise<void>;
  rebindGlobalWorldbooks(scope: HostOperationScope, names: readonly string[], options?: HostCallOptions): Promise<void>;
  rebindCharacterWorldbooks(
    scope: HostOperationScope,
    books: TavernCharacterWorldbooks,
    options?: HostCallOptions,
  ): Promise<void>;
  /** Appends a reply and refreshes only it, so the native receive event fires for it. */
  createAssistantMessage(
    scope: HostOperationScope,
    text: string,
    extra: Readonly<Record<string, unknown>>,
    options?: HostCallOptions,
  ): Promise<void>;
  saveChat(scope: HostOperationScope, options?: HostCallOptions): Promise<void>;
  reloadChat(scope: HostOperationScope, options?: HostCallOptions): Promise<void>;
  warn(message: string, title: string, options: Readonly<Record<string, unknown>>): void;

  /**
   * Runs `work` as the only operation for `key` across every frame of this
   * Tavern window. A caller arriving while one runs receives its outcome and
   * its own `scope` ends as cancelled. A write whose wait expired keeps the
   * key until it settles, so it cannot overlap the next operation; callers
   * meanwhile receive a `host-operation-timeout` naming that unconfirmed write.
   */
  exclusive(scope: HostOperationScope, key: string, work: () => Promise<void>): Promise<void>;
}

const LOCKS = Symbol.for('daoyuan.tavern.exclusive');
type LockOwner = Window & { [LOCKS]?: Map<string, Promise<void>> };

function replaceMessageContents(existing: unknown, message: unknown): boolean {
  if (!isHostRecord(existing) || !isHostRecord(message) || !Object.isExtensible(existing)) return false;
  const keys = Object.keys(existing);
  if (keys.some((key) => !Object.getOwnPropertyDescriptor(existing, key)?.configurable)) return false;
  // TauriTavern keys mounted rows by object identity; update plain message slots in place.
  for (const key of keys) {
    if (!Object.hasOwn(message, key)) Reflect.deleteProperty(existing, key);
  }
  Object.assign(existing, message);
  return true;
}

/** Connects a script frame to its Tavern window, or throws `host-capability-unavailable`. */
export function connectTavernHost(frameWindow: Window, options: TavernHostOptions = {}): TavernHost {
  const owner = findTavernOwnerWindow(frameWindow);
  if (owner === null) throw hostCapabilityUnavailable('SillyTavern window');
  const ownerWindow: Window = owner;
  // Writes each exclusive operation submitted, by its trace, until they settle.
  const holds = new Map<string, Set<Promise<unknown>>>();

  const context = () => readSillyTavernContext(ownerWindow);
  const callContext = (name: string, ...args: unknown[]): unknown => callContextFunction(ownerWindow, name, ...args);
  const callHelper = (name: string, ...args: unknown[]): unknown => {
    const helper = findTavernHelper(ownerWindow);
    if (helper === null) throw hostCapabilityUnavailable('Helper');
    return requireHostFunction(helper, name).call(ownerWindow, ...args);
  };
  const callFrame = (name: string, ...args: unknown[]): unknown => callWindowFunction(frameWindow, name, ...args);
  const events = (event: string, listener: HostEventListener, first = false) => {
    const emitter = context().eventSource;
    if (!isHostRecord(emitter)) throw hostCapabilityUnavailable('eventSource');
    const on = requireHostFunction(emitter, first && typeof emitter.makeFirst === 'function' ? 'makeFirst' : 'on');
    const removeListener = requireHostFunction(emitter, 'removeListener');
    on.call(emitter, event, listener);
    return () => { removeListener.call(emitter, event, listener); };
  };

  const read = <T>(
    scope: HostOperationScope,
    hostOperation: string,
    call: HostCallOptions | undefined,
    run: (signal: AbortSignal) => PromiseLike<T> | T,
  ): Promise<T> => {
    const timeoutMs = call?.timeoutMs ?? options.readTimeoutMs;
    return withHostReadDeadline(scope, { hostOperation, ...(timeoutMs === undefined ? {} : { timeoutMs }) }, run);
  };
  const submit = <T>(
    scope: HostOperationScope,
    writeTarget: string,
    call: HostCallOptions | undefined,
    run: () => PromiseLike<T> | T,
  ): Promise<T> => {
    const timeoutMs = call?.timeoutMs ?? options.writeTimeoutMs;
    const held = holds.get(scope.traceId);
    return withHostWriteDeadline({
      writeTarget,
      timers: scope.timers,
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
      // Callers await their writes, so only one whose wait expired is still pending.
      ...(held === undefined ? {} : { onAbandoned: (pending: Promise<unknown>) => { held.add(pending); } }),
    }, run);
  };
  const write = async <T>(
    scope: HostOperationScope,
    writeTarget: string,
    call: HostCallOptions | undefined,
    run: () => PromiseLike<T> | T,
  ): Promise<T> => {
    scope.throwIfEnded();
    return submit(scope, writeTarget, call, run);
  };

  return Object.freeze({
    window: ownerWindow,
    readChatState: () => {
      const current = context();
      return Object.freeze({
        chatId: requireHostFunction(current, 'getCurrentChatId').call(current),
        characterId: current.characterId,
        groupId: current.groupId,
        characters: current.characters,
        chat: current.chat,
        chatMetadata: current.chatMetadata,
      });
    },
    readCurrentMessageId: () => callFrame('getCurrentMessageId'),
    replaceChatMessage: (index: number, message: unknown) => {
      const chat = context().chat;
      if (!Array.isArray(chat)) throw hostCapabilityUnavailable('chat');
      if (!replaceMessageContents(chat[index], message)) chat[index] = message;
    },
    updateChatMetadata: (update: (live: Record<string, unknown>) => void) => {
      const metadata = context().chatMetadata;
      if (!isHostRecord(metadata)) throw hostCapabilityUnavailable('chatMetadata');
      update(metadata);
    },
    readGlobalWorldbookNames: () => callHelper('getGlobalWorldbookNames'),
    readCharacterWorldbookNames: () => callHelper('getCharWorldbookNames', 'current'),
    onChatChanged: (scope: HostOperationScope, listener: () => void) => {
      subscribeHostEvent(scope, events, 'chat_id_changed', listener);
    },

    readChatFile: (scope: HostOperationScope, chat: TavernChatFile, call?: HostCallOptions) => (
      read(scope, 'readChatFile', call, (signal) => postTavernJson(ownerWindow, context(), '/api/chats/get', {
        ch_name: chat.characterName, file_name: chat.chatId, avatar_url: chat.avatar,
      }, signal))
    ),
    readSettings: (scope: HostOperationScope, call?: HostCallOptions) => (
      read(scope, 'readSettings', call, (signal) => (
        postTavernJson(ownerWindow, context(), '/api/settings/get', {}, signal)
      ))
    ),
    readWorldbook: (scope: HostOperationScope, name: string, call?: HostCallOptions) => (
      read(scope, 'readWorldbook', call, (signal) => (
        postTavernJson(ownerWindow, context(), '/api/worldinfo/get', { name }, signal)
      ))
    ),
    isConnected: () => context().onlineStatus !== 'no_connection',
    isGenerating: () => isTavernGenerating(ownerWindow),
    generateReply: async (scope: HostOperationScope, request: NativeReplyRequest, call?: HostCallOptions) => {
      const timeoutMs = options.readTimeoutMs;
      // Like Tavern's own /trigger, wait for a turn already running in this chat.
      await waitForHostState(scope, { hostOperation: 'generate', ...(timeoutMs === undefined ? {} : { timeoutMs }) },
        () => !isTavernGenerating(ownerWindow) || undefined);
      const turn: { reply?: NativeReply } = {};
      try {
        await runScopedHostRead(scope, { hostOperation: 'generate', ...call }, (running) => {
          const reply = startNativeReply(ownerWindow, request);
          turn.reply = reply;
          running.defer(() => { reply.stop(); });
          return reply.settled;
        });
      } catch (error) {
        const { reply } = turn;
        // Tavern still removes a stopped turn's partial reply; the next operation must not meet it.
        if (reply?.unfinished) await submit(scope, 'chat-message-generate', call, () => Promise.allSettled([reply.settled]));
        throw error;
      }
    },
    validateMvuCommands: async (
      scope: HostOperationScope,
      variables: unknown,
      commands: unknown[],
      call?: HostCallOptions,
    ) => {
      await read(scope, 'validateMvuCommands', call, () => (
        callFrame('eventEmit', 'mag_command_parsed_for_zod', variables, commands)
      ));
    },

    waitForMvu: async (scope: HostOperationScope, call?: MvuWaitOptions) => {
      const timeoutMs = call?.timeoutMs ?? options.readTimeoutMs;
      // MVU publishes its API on the Tavern window once initialized.
      await waitForHostState(scope, { hostOperation: 'waitForMvu', ...(timeoutMs === undefined ? {} : { timeoutMs }) },
        () => {
          call?.assertTarget?.();
          return isHostRecord(Reflect.get(ownerWindow, 'Mvu')) || undefined;
        });
    },

    createWorldbook: async (scope: HostOperationScope, name: string, call?: HostCallOptions) => (
      await write(scope, 'worldbook-create', call, () => callHelper('createWorldbook', name, [])) === true
    ),
    saveWorldbook: async (scope: HostOperationScope, name: string, data: unknown, call?: HostCallOptions) => {
      await write(scope, 'worldbook-save', call, async () => {
        // The immediate native writer updates its cache before it resolves.
        await callContext('saveWorldInfo', name, data, true);
        requestWorldbookEditorReload(ownerWindow, name);
      });
    },
    setChatWorldbook: async (scope: HostOperationScope, name: string | null, call?: HostCallOptions) => {
      await write(scope, 'chat-worldbook-binding', call, () => callHelper('setChatLorebook', name));
    },
    rebindGlobalWorldbooks: async (scope: HostOperationScope, names: readonly string[], call?: HostCallOptions) => {
      await write(scope, 'global-worldbook-binding', call, () => callHelper('rebindGlobalWorldbooks', names));
    },
    rebindCharacterWorldbooks: async (
      scope: HostOperationScope,
      books: TavernCharacterWorldbooks,
      call?: HostCallOptions,
    ) => {
      await write(scope, 'character-worldbook-binding', call, () => callHelper('rebindCharWorldbooks', 'current', books));
    },
    createAssistantMessage: async (
      scope: HostOperationScope,
      text: string,
      extra: Readonly<Record<string, unknown>>,
      call?: HostCallOptions,
    ) => {
      await write(scope, 'chat-message-create', call, () => callHelper(
        'createChatMessages',
        [{ role: 'assistant', message: text, extra }],
        // An affected-message refresh emits the native receive event for the
        // new reply; a full reload of a two-message chat does not.
        { insert_before: 'end', refresh: 'affected' },
      ));
    },
    saveChat: async (scope: HostOperationScope, call?: HostCallOptions) => {
      await write(scope, 'chat-save', call, () => callContext('saveChat'));
    },
    reloadChat: async (scope: HostOperationScope, call?: HostCallOptions) => {
      await write(scope, 'chat-reload', call, () => callContext('reloadCurrentChat'));
    },
    warn: (message: string, title: string, toastOptions: Readonly<Record<string, unknown>>) => {
      showTavernToast(ownerWindow, 'warning', message, title, toastOptions);
    },

    exclusive: (scope: HostOperationScope, key: string, work: () => Promise<void>) => {
      const lockOwner = ownerWindow as LockOwner;
      const locks = lockOwner[LOCKS] ?? (lockOwner[LOCKS] = new Map<string, Promise<void>>());
      const running = locks.get(key);
      if (running !== undefined) {
        scope.end('cancelled');
        return running;
      }
      const held = new Set<Promise<unknown>>();
      holds.set(scope.traceId, held);
      // Released before callers observe the outcome, unless a write whose wait
      // expired is still pending; until it settles, callers learn exactly that.
      const outcome: Promise<void> = Promise.resolve().then(work).finally(() => {
        holds.delete(scope.traceId);
        if (locks.get(key) !== outcome) return;
        if (held.size === 0) {
          locks.delete(key);
          return;
        }
        const settling = Promise.reject(new WorkshopTavernHostError(
          'host-operation-timeout',
          'An earlier Tavern write for this operation is still unconfirmed',
        ));
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Marks the fence handled: every later caller receives this same rejection as its result.
        settling.catch(() => undefined);
        locks.set(key, settling);
        void Promise.allSettled(held).then(() => {
          if (locks.get(key) === settling) locks.delete(key);
        });
      });
      locks.set(key, outcome);
      return outcome;
    },
  });
}
