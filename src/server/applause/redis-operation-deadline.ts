import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';

export type RedisOperationDeadline = {
  run<T>(operation: () => Promise<T>): Promise<T>;
  runWithTimeout<T>(timeoutMs: number, operation: () => Promise<T>): Promise<T>;
  signal(): AbortSignal;
};

function assertValidTimeout(timeoutMs: number): void {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new TypeError('Redis operation deadline must be a positive integer');
  }
}

export function createRedisOperationDeadline(timeoutMs: number): RedisOperationDeadline {
  assertValidTimeout(timeoutMs);
  const activeSignal = new AsyncLocalStorage<AbortSignal>();

  function run<T>(deadlineMs: number, operation: () => Promise<T>): Promise<T> {
    const inherited = activeSignal.getStore();
    if (inherited) return operation();
    return activeSignal.run(AbortSignal.timeout(deadlineMs), operation);
  }

  return {
    run<T>(operation: () => Promise<T>): Promise<T> {
      return run(timeoutMs, operation);
    },
    runWithTimeout<T>(overrideTimeoutMs: number, operation: () => Promise<T>): Promise<T> {
      assertValidTimeout(overrideTimeoutMs);
      return run(overrideTimeoutMs, operation);
    },
    signal(): AbortSignal {
      return activeSignal.getStore() ?? AbortSignal.timeout(timeoutMs);
    },
  };
}
