// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import { subscribeHostEvent, type HostEventListener } from './events';
import { createHostOperationScope } from './scope';
import { connectTavernHelper, snapshotTavernHelperGlobals, type TavernHelperGlobals } from './tavern-helper';

const tavernEvents = { GENERATION_ENDED: 'generation_ended', MESSAGE_UPDATED: 'message_updated' };

function helperEmitter(returnsStop = true) {
  const listeners = new Map<string, Set<HostEventListener>>();
  const subscribe = (event: string, listener: HostEventListener) => {
    const set = listeners.get(event) ?? new Set();
    listeners.set(event, set);
    set.add(listener);
    return returnsStop ? { stop: vi.fn(() => { set.delete(listener); }) } : undefined;
  };
  return {
    eventOn: vi.fn(subscribe),
    eventMakeFirst: vi.fn(subscribe),
    emit: (event: string, ...args: unknown[]) => listeners.get(event)?.forEach((listener) => listener(...args)),
    count: (event: string) => listeners.get(event)?.size ?? 0,
  };
}

describe('Tavern Helper globals', () => {
  it('captures the Helper globals of a script frame', () => {
    const globals = {
      eventOn: vi.fn(),
      eventMakeFirst: vi.fn(),
      tavern_events: tavernEvents,
      retrieveDisplayedMessage: vi.fn(),
      getChatMessages: vi.fn(),
    };

    expect(snapshotTavernHelperGlobals({ ...globals, unrelated: vi.fn() } as unknown as Window)).toEqual(globals);
    expect(snapshotTavernHelperGlobals({ eventOn: 'not a function', tavern_events: [] } as unknown as Window))
      .toBeUndefined();
  });
});

describe('Tavern Helper host', () => {
  it('subscribes by event key and unsubscribes when the operation ends', () => {
    const helper = helperEmitter();
    const host = connectTavernHelper({ eventOn: helper.eventOn, tavern_events: tavernEvents });
    const scope = createHostOperationScope({ operation: 'term widget instance' });
    const listener = vi.fn();

    subscribeHostEvent(scope, host.events(), 'MESSAGE_UPDATED', listener);
    helper.emit('message_updated', 3);
    scope.end('disposed');
    helper.emit('message_updated', 4);

    expect(listener).toHaveBeenCalledExactlyOnceWith(3);
    expect(helper.count('message_updated')).toBe(0);
  });

  it('subscribes first-priority listeners through eventMakeFirst, else eventOn', () => {
    const helper = helperEmitter();
    const scope = createHostOperationScope({ operation: 'term widget instance' });

    subscribeHostEvent(scope, connectTavernHelper({
      eventOn: helper.eventOn,
      eventMakeFirst: helper.eventMakeFirst,
      tavern_events: tavernEvents,
    }).events('first'), 'GENERATION_ENDED', vi.fn());
    subscribeHostEvent(scope, connectTavernHelper({
      eventOn: helper.eventOn,
      tavern_events: tavernEvents,
    }).events('first'), 'GENERATION_ENDED', vi.fn());

    expect(helper.eventMakeFirst).toHaveBeenCalledOnce();
    expect(helper.eventOn).toHaveBeenCalledOnce();
    scope.end();
  });

  it('silences a listener the host gave no way to unsubscribe', () => {
    const helper = helperEmitter(false);
    const host = connectTavernHelper({ eventOn: helper.eventOn, tavern_events: tavernEvents });
    const scope = createHostOperationScope({ operation: 'term widget instance' });
    const listener = vi.fn();

    subscribeHostEvent(scope, host.events(), 'MESSAGE_UPDATED', listener);
    scope.end('disposed');
    helper.emit('message_updated', 1);

    expect(listener).not.toHaveBeenCalled();
  });

  it('subscribes nothing for an unknown event key or without Tavern Helper', () => {
    const helper = helperEmitter();
    const scope = createHostOperationScope({ operation: 'term widget instance' });

    subscribeHostEvent(scope, connectTavernHelper({ eventOn: helper.eventOn, tavern_events: tavernEvents })
      .events(), 'UNKNOWN_EVENT', vi.fn());
    subscribeHostEvent(scope, connectTavernHelper(undefined).events(), 'MESSAGE_UPDATED', vi.fn());

    expect(helper.eventOn).not.toHaveBeenCalled();
    scope.end();
  });

  it('reads messages through the captured globals', () => {
    const element = { tagName: 'DIV' };
    const globals: TavernHelperGlobals = {
      retrieveDisplayedMessage: vi.fn(() => element),
      getChatMessages: vi.fn(() => [{ role: 'assistant' }]),
    };
    const host = connectTavernHelper(globals);

    expect(host.readDisplayedMessage(2)).toBe(element);
    expect(host.readChatMessages(2, { role: 'all' })).toEqual([{ role: 'assistant' }]);
    expect(globals.getChatMessages).toHaveBeenCalledWith(2, { role: 'all' });
    expect(connectTavernHelper(undefined).readChatMessages(2)).toBeUndefined();
  });
});

describe('parent Tavern operations', () => {
  it('detaches the exact listener from a Helper that returns an ineffective stop', () => {
    const listeners = new Set<HostEventListener>();
    const globals = snapshotTavernHelperGlobals({
      tavern_events: tavernEvents,
      eventOn: (_event: string, listener: HostEventListener) => { listeners.add(listener); return { stop() {} }; },
      eventRemoveListener: (_event: string, listener: HostEventListener) => listeners.delete(listener),
    } as unknown as Window);
    const stop = connectTavernHelper(globals).events()('MESSAGE_UPDATED', vi.fn());
    expect(listeners.size).toBe(1);
    stop();
    expect(listeners.size).toBe(0);
  });

  it('retains native event order and subscriptions after the supplying frame leaves', () => {
    const listeners: HostEventListener[] = [];
    const eventSource = {
      on(_event: string, listener: HostEventListener) { listeners.push(listener); },
      makeFirst(_event: string, listener: HostEventListener) { listeners.unshift(listener); },
      removeListener(_event: string, listener: HostEventListener) { listeners.splice(listeners.indexOf(listener), 1); },
    };
    const parent = { SillyTavern: { getContext: () => ({ eventSource, event_types: tavernEvents }) } };
    const frame = { parent, eventOn: vi.fn(), tavern_events: tavernEvents };
    const host = connectTavernHelper(snapshotTavernHelperGlobals(frame as unknown as Window), { hostWindow: parent as unknown as Window });
    const order: string[] = [];
    const stopNormal = host.events()('MESSAGE_UPDATED', () => order.push('normal'));
    const stopFirst = host.events('first')('MESSAGE_UPDATED', () => order.push('first'));
    listeners.forEach((listener) => listener(3));
    expect(order).toEqual(['first', 'normal']);
    expect(frame.eventOn).not.toHaveBeenCalled();
    const queued = [...listeners];
    stopFirst();
    stopNormal();
    queued.forEach((listener) => listener(4));
    expect(order).toEqual(['first', 'normal']);
    expect(listeners).toHaveLength(0);
  });

  it('reads only scalar role and visibility from the current row, including narrator messages', () => {
    const rows = [
      { is_user: false, get mes() { throw Error('message body accessed'); }, get swipes() { throw Error('swipes accessed'); },
        get variables() { throw Error('MVU accessed'); } },
      { is_user: true, is_system: true },
      { extra: { type: 'custom-narrator' } },
      { is_user: true, extra: { type: 'custom-narrator' }, is_system: true },
    ];
    const context = { chat: rows, system_message_types: { NARRATOR: 'custom-narrator' } };
    const hostWindow = { SillyTavern: { getContext: () => context } } as unknown as Window;
    const full = vi.fn();
    const host = connectTavernHelper({ getChatMessages: full }, { hostWindow });
    expect(rows.map((_row, i) => host.readChatMessageSummary(i))).toEqual([
      { role: 'assistant', isHidden: false }, { role: 'user', isHidden: true },
      { role: 'system', isHidden: false }, { role: 'unknown', isHidden: true },
    ]);
    rows.shift();
    expect(host.readChatMessageSummary(0)).toEqual({ role: 'user', isHidden: true });
    expect(full).not.toHaveBeenCalled();
  });

  it('allows Helper fallback only when the native chat array is unavailable', () => {
    const context: { chat?: unknown } = {};
    const hostWindow = { SillyTavern: { getContext: () => context } } as unknown as Window;
    const host = connectTavernHelper(undefined, { hostWindow });
    expect(host.readChatMessageSummary(0)).toBeUndefined();

    context.chat = [{ is_user: false }, null, 'invalid row'];
    for (const id of [-1, 0.5, 1, 2, 3]) {
      const summary = host.readChatMessageSummary(id);
      expect(summary).toEqual({ role: 'unknown', isHidden: false });
      expect(Object.isFrozen(summary)).toBe(true);
    }
  });
});
