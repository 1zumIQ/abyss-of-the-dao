import type { HostEventListener, HostEventSource } from './events';
import { findSillyTavernContext, findTavernOwnerWindow, nativeTavernEvents, readTavernChatMessageSummary, type TavernChatMessageSummary } from './host-window';
import { isHostRecord } from './values';

type TavernHelperSubscribe = (event: string, listener: HostEventListener) => { stop?: () => void } | void;

export type TavernChatMessagesQuery = Readonly<{
  role?: 'assistant' | 'all' | string;
  hide_state?: 'unhidden' | string;
}>;

/**
 * The Tavern Helper globals JS-Slash-Runner projects into each script frame.
 * A frame captures them for a window that has none, so this shape crosses
 * independently released scripts and is read field by field.
 */
export type TavernHelperGlobals = {
  tavern_events?: Record<string, unknown>;
  eventOn?: TavernHelperSubscribe;
  eventRemoveListener?: (event: string, listener: HostEventListener) => void;
  eventMakeFirst?: TavernHelperSubscribe;
  retrieveDisplayedMessage?: (messageId: number) => unknown;
  getChatMessages?: (messageId: number, query?: TavernChatMessagesQuery) => unknown;
};

/** `first` runs a listener before the host's own handlers, where Tavern Helper supports it. */
export type HostEventPriority = 'normal' | 'first';

/** The Tavern Helper surface a script works with; host values are returned unvalidated. */
export interface TavernHelperHost {
  /**
   * Events named by their `tavern_events` key, such as `GENERATION_ENDED`.
   * An unknown key or a missing emitter subscribes nothing. A listener stays
   * silent once removed, even when the host returned no way to unsubscribe it.
   */
  events(priority?: HostEventPriority): HostEventSource;
  /** Reads native role and visibility. Only an unavailable native chat returns undefined. */
  readChatMessageSummary(messageId: number): TavernChatMessageSummary | undefined;
  /** The rendered message, or undefined without Tavern Helper. Host errors propagate. */
  readDisplayedMessage(messageId: number): unknown;
  /** Chat messages matching `query`, or undefined without Tavern Helper. Host errors propagate. */
  readChatMessages(messageId: number, query?: TavernChatMessagesQuery): unknown;
}

/** Captures the window's Tavern Helper globals once, or undefined when it has none. */
export function snapshotTavernHelperGlobals(sourceWindow: Window): TavernHelperGlobals | undefined {
  const source = sourceWindow as Window & Record<string, unknown>;
  const globals: TavernHelperGlobals = {};
  if (typeof source.eventOn === 'function') {
    globals.eventOn = source.eventOn as TavernHelperSubscribe;
  }
  if (typeof source.eventRemoveListener === 'function') {
    globals.eventRemoveListener = source.eventRemoveListener as TavernHelperGlobals['eventRemoveListener'];
  }
  if (typeof source.eventMakeFirst === 'function') {
    globals.eventMakeFirst = source.eventMakeFirst as TavernHelperSubscribe;
  }
  if (isHostRecord(source.tavern_events)) {
    globals.tavern_events = source.tavern_events;
  }
  if (typeof source.retrieveDisplayedMessage === 'function') {
    globals.retrieveDisplayedMessage = source.retrieveDisplayedMessage as TavernHelperGlobals['retrieveDisplayedMessage'];
  }
  if (typeof source.getChatMessages === 'function') {
    globals.getChatMessages = source.getChatMessages as TavernHelperGlobals['getChatMessages'];
  }
  return Object.keys(globals).length > 0 ? globals : undefined;
}

/**
 * Works with captured Tavern Helper globals. Each field is checked when used,
 * so globals captured by an older or newer script behave the same.
 */
export function connectTavernHelper(
  globals: TavernHelperGlobals | undefined,
  options?: { hostWindow?: Window; fallbackEvents?: TavernHelperHost['events'] },
): TavernHelperHost {
  const host = options?.hostWindow && (findTavernOwnerWindow(options.hostWindow) ?? options.hostWindow);
  const subscriber = (priority: HostEventPriority): TavernHelperSubscribe | undefined => {
    const first = priority === 'first' ? globals?.eventMakeFirst : undefined;
    const subscribe = typeof first === 'function' ? first : globals?.eventOn;
    return typeof subscribe === 'function' ? subscribe : undefined;
  };

  return Object.freeze({
    events: (priority: HostEventPriority = 'normal'): HostEventSource => (key, listener) => {
      const context = host && findSillyTavernContext(host);
      const names = context?.eventTypes ?? context?.event_types ?? globals?.tavern_events;
      const nativeEvent = isHostRecord(names) ? names[key] : undefined;
      if (typeof nativeEvent === 'string') {
        const native = nativeTavernEvents(context, priority === 'first');
        if (native) return native(nativeEvent, listener);
      }
      if (options?.fallbackEvents) return options.fallbackEvents(priority)(key, listener);
      const subscribe = subscriber(priority);
      const events = globals?.tavern_events;
      const event = isHostRecord(events) ? events[key] : undefined;
      if (subscribe === undefined || typeof event !== 'string') return () => undefined;
      let live = true;
      const wrapped = (...args: unknown[]) => {
        if (live) listener(...args);
      };
      const subscription = subscribe.call(globals, event, wrapped);
      return () => {
        if (!live) return;
        live = false;
        if (typeof globals?.eventRemoveListener === 'function') globals.eventRemoveListener(event, wrapped);
        else subscription?.stop?.();
      };
    },
    readChatMessageSummary: (messageId: number) => host && readTavernChatMessageSummary(host, messageId),
    readDisplayedMessage: (messageId: number) => (
      typeof globals?.retrieveDisplayedMessage === 'function'
        ? globals.retrieveDisplayedMessage(messageId)
        : undefined
    ),
    readChatMessages: (messageId: number, query?: TavernChatMessagesQuery) => (
      typeof globals?.getChatMessages === 'function'
        ? globals.getChatMessages(messageId, query)
        : undefined
    ),
  });
}
