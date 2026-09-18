import { readEmbedCapabilities, type EmbedCapabilities } from './capabilities';

export type AbortTimeoutStrategy =
  | 'abort-signal-timeout'
  | 'abort-controller-fallback'
  | 'unavailable';

export type AbortTimeoutSignal = Readonly<{
  signal?: AbortSignal;
  strategy: AbortTimeoutStrategy;
  dispose(): void;
}>;

type AbortTimeoutWindow = Window & {
  AbortController?: typeof AbortController;
  AbortSignal?: { timeout?: (milliseconds: number) => AbortSignal };
};

/** Degrades AbortSignal.timeout to an AbortController timer, then to no signal. */
export function resolveAbortTimeoutStrategy(
  capabilities: EmbedCapabilities,
): AbortTimeoutStrategy {
  if (capabilities.abortSignalTimeout) return 'abort-signal-timeout';
  return capabilities.abortController ? 'abort-controller-fallback' : 'unavailable';
}

export function createAbortTimeoutSignal(
  targetWindow: Window,
  timeoutMs: number,
): AbortTimeoutSignal {
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
    throw new RangeError('Abort timeout must be a finite, non-negative number.');
  }

  const constructors = targetWindow as AbortTimeoutWindow;
  const strategy = resolveAbortTimeoutStrategy(readEmbedCapabilities(targetWindow));

  if (strategy === 'abort-signal-timeout') {
    return {
      signal: constructors.AbortSignal!.timeout!(timeoutMs),
      strategy,
      dispose: noop,
    };
  }

  if (strategy === 'abort-controller-fallback') {
    const controller = new constructors.AbortController!();
    const timeout = targetWindow.setTimeout(() => controller.abort(), timeoutMs);
    let active = true;

    return {
      signal: controller.signal,
      strategy,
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
    strategy,
    dispose: noop,
  };
}

function noop(): void {}
