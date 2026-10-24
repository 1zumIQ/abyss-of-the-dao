import { afterEach, describe, expect, it, vi } from 'vitest';

import { observeRequestLifetime } from '@daoyuan/monitoring/request-lifetime';

/** A page whose current `pagehide` listeners are visible to the test. */
function stubPage() {
  const listeners = new Set<EventListenerOrEventListenerObject>();
  vi.stubGlobal('addEventListener', (type: string, listener: EventListenerOrEventListenerObject) => {
    if (type === 'pagehide') listeners.add(listener);
  });
  vi.stubGlobal('removeEventListener', (type: string, listener: EventListenerOrEventListenerObject) => {
    if (type === 'pagehide') listeners.delete(listener);
  });
  return {
    listeners,
    hide() {
      for (const listener of [...listeners]) {
        if (typeof listener === 'function') listener(new Event('pagehide'));
        else listener.handleEvent(new Event('pagehide'));
      }
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('request lifetime observation', () => {
  it('attributes only a pagehide that fires while the request is pending', async () => {
    const page = stubPage();
    const rejection = new TypeError('Failed to fetch');
    page.hide();

    await expect(observeRequestLifetime(async () => {
      throw rejection;
    })).resolves.toEqual({
      status: 'rejected',
      reason: rejection,
      lifetime: { elapsedMs: expect.any(Number), pageHidden: false },
    });
    await expect(observeRequestLifetime(async () => {
      page.hide();
      throw rejection;
    })).resolves.toEqual({
      status: 'rejected',
      reason: rejection,
      lifetime: { elapsedMs: expect.any(Number), pageHidden: true },
    });
  });

  it('listens only while the request is pending', async () => {
    const page = stubPage();
    let settle!: (value: string) => void;
    const fulfilled = observeRequestLifetime(() => new Promise<string>((resolve) => {
      settle = resolve;
    }));
    expect(page.listeners.size).toBe(1);
    settle('response');
    await expect(fulfilled).resolves.toEqual({ status: 'fulfilled', value: 'response' });
    expect(page.listeners.size).toBe(0);

    await observeRequestLifetime(() => Promise.reject(new Error('offline')));
    expect(page.listeners.size).toBe(0);
  });
});
