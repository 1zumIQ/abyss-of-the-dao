export type AbortTimeoutStrategy =
  | 'abort-signal-timeout'
  | 'abort-controller-fallback'
  | 'unavailable';

export type AbortTimeoutCapabilities = {
  abortController: boolean;
  abortSignalTimeout: boolean;
  strategy: AbortTimeoutStrategy;
};

export type AbortTimeoutSignal = {
  signal?: AbortSignal;
  strategy: AbortTimeoutStrategy;
  dispose(): void;
};

type AbortSignalTimeoutConstructor = {
  timeout?: (milliseconds: number) => AbortSignal;
};

type AbortTimeoutWindow = Window & {
  AbortController?: typeof AbortController;
  AbortSignal?: AbortSignalTimeoutConstructor;
};

export function inspectAbortTimeoutCapabilities(
  targetWindow: Window,
): AbortTimeoutCapabilities {
  const constructors = targetWindow as AbortTimeoutWindow;
  const abortSignalTimeout = typeof constructors.AbortSignal?.timeout === 'function';
  const abortController = typeof constructors.AbortController === 'function';

  return {
    abortController,
    abortSignalTimeout,
    strategy: abortSignalTimeout
      ? 'abort-signal-timeout'
      : abortController
        ? 'abort-controller-fallback'
        : 'unavailable',
  };
}

export function createAbortTimeoutSignal(
  targetWindow: Window,
  timeoutMs: number,
): AbortTimeoutSignal {
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
    throw new RangeError('Abort timeout must be a finite, non-negative number.');
  }

  const constructors = targetWindow as AbortTimeoutWindow;
  const capabilities = inspectAbortTimeoutCapabilities(targetWindow);

  if (capabilities.strategy === 'abort-signal-timeout') {
    return {
      signal: constructors.AbortSignal!.timeout!(timeoutMs),
      strategy: capabilities.strategy,
      dispose: noop,
    };
  }

  if (capabilities.strategy === 'abort-controller-fallback') {
    const controller = new constructors.AbortController!();
    const timeout = targetWindow.setTimeout(() => controller.abort(), timeoutMs);
    let active = true;

    return {
      signal: controller.signal,
      strategy: capabilities.strategy,
      dispose: () => {
        if (!active) {
          return;
        }
        active = false;
        targetWindow.clearTimeout(timeout);
      },
    };
  }

  return {
    strategy: capabilities.strategy,
    dispose: noop,
  };
}

function noop(): void {}
