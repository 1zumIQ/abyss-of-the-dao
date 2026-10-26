import { describe, expect, it, vi } from 'vitest';

import {
  cancelGlobalTimeout,
  scheduleGlobalTimeout,
} from './timers';

describe('browser timer adapters', () => {
  it('preserves the global receiver when used as an injected object method', () => {
    const callback = vi.fn();
    const handle = 42 as unknown as ReturnType<typeof setTimeout>;
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(
      function receiverSensitiveSetTimeout(
        this: typeof globalThis,
        receivedCallback: TimerHandler,
        delay?: number,
      ) {
        expect(this).toBe(globalThis);
        expect(receivedCallback).toBe(callback);
        expect(delay).toBe(250);
        return handle;
      },
    );
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout').mockImplementation(
      function receiverSensitiveClearTimeout(
        this: typeof globalThis,
        receivedHandle?: Parameters<typeof globalThis.clearTimeout>[0],
      ) {
        expect(this).toBe(globalThis);
        expect(receivedHandle).toBe(handle);
      },
    );
    const timers = {
      schedule: scheduleGlobalTimeout,
      cancel: cancelGlobalTimeout,
    };

    expect(timers.schedule(callback, 250)).toBe(handle);
    timers.cancel(handle);

    expect(setTimeoutSpy).toHaveBeenCalledOnce();
    expect(clearTimeoutSpy).toHaveBeenCalledOnce();
  });
});
