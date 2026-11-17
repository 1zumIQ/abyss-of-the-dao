'use client';
import { useCallback, useState } from 'react';

const MAX_REMEMBERED_VALUES = 64;
const remembered = new Map<string, unknown>();

/**
 * `useState` whose latest value outlives the component for the life of the page (until reload), keyed by
 * `key`. For view state that no history entry owns, such as a filter kept across section switches or a view
 * inside a dialog. Values stay in memory only; the oldest keys are dropped beyond a small bound.
 */
export function useRememberedState<Value>(
  key: string,
  initial: Value,
): readonly [Value, (next: Value) => void] {
  const [value, setValue] = useState<Value>(() => (
    remembered.has(key) ? remembered.get(key) as Value : initial
  ));
  const update = useCallback((next: Value) => {
    setValue(next);
    remembered.delete(key);
    remembered.set(key, next);
    if (remembered.size > MAX_REMEMBERED_VALUES) {
      remembered.delete(remembered.keys().next().value as string);
    }
  }, [key]);
  return [value, update] as const;
}

/** Forgets every remembered value, as a reload does. */
export function forgetRememberedState(): void {
  remembered.clear();
}
