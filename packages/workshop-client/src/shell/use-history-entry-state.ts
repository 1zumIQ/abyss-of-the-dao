'use client';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import {
  readHistoryEntryValue,
  writeHistoryEntryValue,
} from '@daoyuan/workshop-client/browser/history-entry-state';

/** Becomes true once any instance has committed, i.e. the document is past hydration. */
let documentHydrated = false;

export type HistoryEntryStateUpdate = Readonly<{
  /** Rewrites the entry's address together with the value. */
  url?: string;
}>;

export type HistoryEntryState<Value> = readonly [
  value: Value,
  /** Sets the value and records it on the current entry. */
  update: (next: Value, options?: HistoryEntryStateUpdate) => void,
  /** Sets the value without recording it, for state re-derived from new props. */
  reset: (next: Value) => void,
];

/**
 * `useState` whose value is recorded on the current history entry, so a page remounted by Back or Forward
 * (or reloaded) resumes it, while a new entry starts from `initial`. `key` must be unique among the state
 * kept by one page; `decode` validates recorded values and returns null to reject them.
 *
 * Mounts after hydration read the entry synchronously. During hydration the first render uses `initial`,
 * matching the server, and the recorded value is applied before paint.
 */
export function useHistoryEntryState<Value>(
  key: string,
  initial: Value | (() => Value),
  decode: (value: unknown) => Value | null,
): HistoryEntryState<Value> {
  const decodeRef = useRef(decode);
  decodeRef.current = decode;
  const readAtMount = useRef(documentHydrated);
  const [value, setValue] = useState<Value>(() => {
    const recorded = documentHydrated ? readHistoryEntryValue(key, decode) : null;
    if (recorded !== null) return recorded;
    return typeof initial === 'function' ? (initial as () => Value)() : initial;
  });

  useLayoutEffect(() => {
    if (!readAtMount.current) {
      const recorded = readHistoryEntryValue(key, decodeRef.current);
      if (recorded !== null) setValue(recorded);
    }
    documentHydrated = true;
  }, [key]);

  const valueRef = useRef(value);
  valueRef.current = value;
  const update = useCallback((next: Value, options?: HistoryEntryStateUpdate) => {
    // Unchanged values (hosts echoing a reported value) neither re-render nor rewrite the entry.
    if (Object.is(next, valueRef.current) && options?.url === undefined) return;
    valueRef.current = next;
    setValue(next);
    writeHistoryEntryValue(key, next, options?.url);
  }, [key]);

  return [value, update, setValue] as const;
}
