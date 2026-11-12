'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * A provider-owned value read outside React state, so changing it re-renders
 * only the components whose selected slice changed, not every consumer of
 * the provider's context.
 */
export type ExternalStore<T> = Readonly<{
  get: () => T;
  set: (next: T | ((previous: T) => T)) => void;
  subscribe: (listener: () => void) => () => void;
}>;

export function createExternalStore<T>(initial: T): ExternalStore<T> {
  let value = initial;
  const listeners = new Set<() => void>();

  return {
    get: () => value,
    set: (next) => {
      const resolved = typeof next === 'function' ? (next as (previous: T) => T)(value) : next;
      if (Object.is(resolved, value)) return;
      value = resolved;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Reads one slice of a store. The selector must return the same value
 * (by `Object.is`) for the same store value: a primitive or a part of it.
 */
export function useExternalStoreSelector<T, S>(store: Pick<ExternalStore<T>, 'get' | 'subscribe'>, selector: (value: T) => S): S {
  const getSnapshot = useCallback(() => selector(store.get()), [selector, store]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}
