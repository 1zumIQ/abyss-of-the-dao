import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';

export type RedisOperationDeadline = {
  run<T>(operation: () => Promise<T>): Promise<T>;
  signal(): AbortSignal;
};

export function createRedisOperationDeadline(timeoutMs: number): RedisOperationDeadline {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new TypeError('Redis operation deadline must be a positive integer');
  }
  const activeSignal = new AsyncLocalStorage<AbortSignal>();

  return {
    run<T>(operation: () => Promise<T>): Promise<T> {
      const inherited = activeSignal.getStore();
      if (inherited) return operation();
      return activeSignal.run(AbortSignal.timeout(timeoutMs), operation);
    },
    signal(): AbortSignal {
      return activeSignal.getStore() ?? AbortSignal.timeout(timeoutMs);
    },
  };
}
