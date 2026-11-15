import { afterEach, describe, expect, it, vi } from 'vitest';

import { anyAbortSignal } from './abort-signal';

const nativeAny = Object.getOwnPropertyDescriptor(AbortSignal, 'any');

function removeNativeAny(): void {
  Reflect.deleteProperty(AbortSignal, 'any');
}

afterEach(() => {
  if (nativeAny) Object.defineProperty(AbortSignal, 'any', nativeAny);
  vi.restoreAllMocks();
});

describe('anyAbortSignal', () => {
  it('uses the engine composition when it exists', () => {
    const composed = new AbortController().signal;
    const any = vi.fn(() => composed);
    Object.defineProperty(AbortSignal, 'any', { configurable: true, writable: true, value: any });
    const sources = [new AbortController().signal, new AbortController().signal];

    expect(anyAbortSignal(sources)).toBe(composed);
    expect(any).toHaveBeenCalledWith(sources);
  });

  describe('without AbortSignal.any', () => {
    it('aborts with the reason of the first source to abort', () => {
      removeNativeAny();
      const first = new AbortController();
      const second = new AbortController();
      const signal = anyAbortSignal([first.signal, second.signal]);

      expect(signal.aborted).toBe(false);
      second.abort('deadline');
      first.abort('caller');

      expect(signal.aborted).toBe(true);
      expect(signal.reason).toBe('deadline');
    });

    it('is already aborted when a source is', () => {
      removeNativeAny();
      const pending = new AbortController();
      const aborted = new AbortController();
      aborted.abort('left');

      const signal = anyAbortSignal([pending.signal, aborted.signal]);

      expect(signal.aborted).toBe(true);
      expect(signal.reason).toBe('left');
    });

    it('stops listening to every source once it aborts', () => {
      removeNativeAny();
      const first = new AbortController();
      const second = new AbortController();
      const removeFromSecond = vi.spyOn(second.signal, 'removeEventListener');
      const signal = anyAbortSignal([first.signal, second.signal]);
      const onAbort = vi.fn();
      signal.addEventListener('abort', onAbort);

      first.abort('done');
      second.abort('later');

      expect(onAbort).toHaveBeenCalledTimes(1);
      expect(removeFromSecond).toHaveBeenCalledWith('abort', expect.any(Function));
    });
  });
});
