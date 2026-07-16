import { useEffect, useRef, useState } from 'react';

export function useLocalStorageState<T>(key: string, initialValue: T): [T, (nextValue: T) => void, boolean] {
  const initialValueRef = useRef(initialValue);
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  const [value, setValue] = useState<T>(initialValue);

  useEffect(() => {
    initialValueRef.current = initialValue;
  }, [initialValue]);

  useEffect(() => {
    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) return;

      try {
        const raw = window.localStorage.getItem(key);
        setValue(raw ? (JSON.parse(raw) as T) : initialValueRef.current);
      } catch {
        setValue(initialValueRef.current);
      } finally {
        setHydratedKey(key);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [key]);

  useEffect(() => {
    if (hydratedKey !== key) return;

    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota or privacy-mode failures; UI state can remain in memory.
    }
  }, [hydratedKey, key, value]);

  return [value, setValue, hydratedKey === key];
}
