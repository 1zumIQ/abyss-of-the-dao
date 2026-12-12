// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';

import { subscribeHostEvent, watchHostEvent, type HostEventListener, type HostEventSource } from './events';
import { createHostOperationScope } from './scope';

function hostEmitter() {
  const listeners = new Map<string, Set<HostEventListener>>();
  const source: HostEventSource = (event, listener) => {
    const set = listeners.get(event) ?? new Set();
    listeners.set(event, set);
    set.add(listener);
    return () => set.delete(listener);
  };
  return {
    source,
    emit: (event: string, ...args: unknown[]) => listeners.get(event)?.forEach((listener) => listener(...args)),
    count: (event: string) => listeners.get(event)?.size ?? 0,
  };
}

describe('host events', () => {
  it('removes a subscription when its operation ends', () => {
    const host = hostEmitter();
    const scope = createHostOperationScope({ operation: 'chat change subscription' });
    const listener = vi.fn();
    subscribeHostEvent(scope, host.source, 'chat_id_changed', listener);
    host.emit('chat_id_changed');
    scope.end();
    host.emit('chat_id_changed');
    expect(listener).toHaveBeenCalledOnce();
    expect(host.count('chat_id_changed')).toBe(0);
  });

  it('delivers an accepted confirmation that arrived before the wait began', async () => {
    const host = hostEmitter();
    const scope = createHostOperationScope({ operation: 'managed worldbook write' });
    const watch = watchHostEvent(scope, host.source, 'worldinfo_updated', (name) => name === 'Book');
    host.emit('worldinfo_updated', 'Other', {});
    host.emit('worldinfo_updated', 'Book', { entries: {} });
    await expect(watch.next(performance.now() + 1_000)).resolves.toEqual(['Book', { entries: {} }]);
    scope.end();
    expect(host.count('worldinfo_updated')).toBe(0);
  });

  it('stops waiting at the deadline and leaves no timer or listener once the operation ends', async () => {
    const timers = createVirtualTimers();
    const host = hostEmitter();
    const scope = createHostOperationScope({ operation: 'binding confirmation', timers: timers.port });
    const watch = watchHostEvent(scope, host.source, 'settings_updated');
    const next = watch.next(timers.port.now() + 5_000);
    timers.advance(4_999);
    const early = timers.pending();
    timers.advance(1);
    await expect(next).resolves.toBeNull();
    scope.end();
    expect({ early, listeners: host.count('settings_updated'), timers: timers.pending() })
      .toEqual({ early: 1, listeners: 0, timers: 0 });
  });

  it('rejects a pending wait with the ending of its operation', async () => {
    const host = hostEmitter();
    const scope = createHostOperationScope({ operation: 'binding confirmation' });
    const next = watchHostEvent(scope, host.source, 'settings_updated').next(performance.now() + 60_000);
    scope.end('disposed');
    await expect(next).rejects.toMatchObject({ ending: 'disposed' });
  });
});
