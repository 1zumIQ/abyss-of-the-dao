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

    subscribeHostEvent(scope, host.eventSource(), 'MESSAGE_UPDATED', listener);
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
    }).eventSource('first'), 'GENERATION_ENDED', vi.fn());
    subscribeHostEvent(scope, connectTavernHelper({
      eventOn: helper.eventOn,
      tavern_events: tavernEvents,
    }).eventSource('first'), 'GENERATION_ENDED', vi.fn());

    expect(helper.eventMakeFirst).toHaveBeenCalledOnce();
    expect(helper.eventOn).toHaveBeenCalledOnce();
    scope.end();
  });

  it('silences a listener the host gave no way to unsubscribe', () => {
    const helper = helperEmitter(false);
    const host = connectTavernHelper({ eventOn: helper.eventOn, tavern_events: tavernEvents });
    const scope = createHostOperationScope({ operation: 'term widget instance' });
    const listener = vi.fn();

    subscribeHostEvent(scope, host.eventSource(), 'MESSAGE_UPDATED', listener);
    scope.end('disposed');
    helper.emit('message_updated', 1);

    expect(listener).not.toHaveBeenCalled();
  });

  it('subscribes nothing for an unknown event key or without Tavern Helper', () => {
    const helper = helperEmitter();
    const scope = createHostOperationScope({ operation: 'term widget instance' });

    subscribeHostEvent(scope, connectTavernHelper({ eventOn: helper.eventOn, tavern_events: tavernEvents })
      .eventSource(), 'UNKNOWN_EVENT', vi.fn());
    subscribeHostEvent(scope, connectTavernHelper(undefined).eventSource(), 'MESSAGE_UPDATED', vi.fn());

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
