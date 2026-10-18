import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAbortTimeoutSignal,
  inspectAbortTimeoutCapabilities,
} from './abort-timeout';

describe('abort timeout compatibility', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('prefers AbortSignal.timeout when the WebView provides it', () => {
    const controller = new AbortController();
    const timeout = vi.fn(() => controller.signal);
    const targetWindow = createTargetWindow({
      AbortSignal: { timeout },
      AbortController,
    });

    expect(inspectAbortTimeoutCapabilities(targetWindow)).toEqual({
      abortController: true,
      abortSignalTimeout: true,
      strategy: 'abort-signal-timeout',
    });

    const result = createAbortTimeoutSignal(targetWindow, 20_000);

    expect(timeout).toHaveBeenCalledWith(20_000);
    expect(result.signal).toBe(controller.signal);
    expect(result.strategy).toBe('abort-signal-timeout');
  });

  it('uses an AbortController timer fallback when AbortSignal.timeout is unavailable', () => {
    vi.useFakeTimers();
    const targetWindow = createTargetWindow({
      AbortSignal: {},
      AbortController,
    });

    expect(inspectAbortTimeoutCapabilities(targetWindow)).toEqual({
      abortController: true,
      abortSignalTimeout: false,
      strategy: 'abort-controller-fallback',
    });

    const result = createAbortTimeoutSignal(targetWindow, 20_000);

    vi.advanceTimersByTime(19_999);
    expect(result.signal?.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(result.signal?.aborted).toBe(true);
  });

  it('clears a pending fallback timer after the request settles', () => {
    vi.useFakeTimers();
    const targetWindow = createTargetWindow({
      AbortSignal: {},
      AbortController,
    });
    const result = createAbortTimeoutSignal(targetWindow, 20_000);

    result.dispose();
    vi.advanceTimersByTime(20_000);

    expect(result.signal?.aborted).toBe(false);
  });

  it('reports unavailable cancellation without touching missing globals', () => {
    const targetWindow = createTargetWindow({});

    expect(inspectAbortTimeoutCapabilities(targetWindow)).toEqual({
      abortController: false,
      abortSignalTimeout: false,
      strategy: 'unavailable',
    });
    const result = createAbortTimeoutSignal(targetWindow, 20_000);
    expect(result).toMatchObject({
      strategy: 'unavailable',
    });
    expect(result.signal).toBeUndefined();
  });
});

function createTargetWindow({
  AbortSignal,
  AbortController,
}: {
  AbortSignal?: { timeout?: (milliseconds: number) => AbortSignal };
  AbortController?: typeof globalThis.AbortController;
}): Window {
  return {
    AbortSignal,
    AbortController,
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
  } as unknown as Window;
}
