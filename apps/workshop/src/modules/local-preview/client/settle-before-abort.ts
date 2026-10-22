'use client';

/**
 * Settles with `operation` unless `signal` aborts first; the abort then wins
 * with `abortReason(signal)`. A non-Error rejection is wrapped so callers can
 * always classify the failure.
 */
export function settleBeforeAbort<T>(
  operation: PromiseLike<T>,
  signal: AbortSignal,
  options: Readonly<{
    abortReason(signal: AbortSignal): Error;
    failureMessage: string;
  }>,
): Promise<T> {
  if (signal.aborted) return Promise.reject(options.abortReason(signal));
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (
      settle: (value: T | PromiseLike<T>) => void,
      value: T | PromiseLike<T>,
    ) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      settle(value);
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      reject(error instanceof Error
        ? error
        : new Error(options.failureMessage, { cause: error }));
    };
    const onAbort = () => fail(options.abortReason(signal));
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(operation).then(
      (value) => finish(resolve, value),
      fail,
    );
  });
}
