import { useEffect, useState } from 'react';

export function useLocalStorageState<T>(key: string, initialValue: T): [T, (nextValue: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initialValue;
    } catch {
      return initialValue;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota or privacy-mode failures; UI state can remain in memory.
    }
  }, [key, value]);

  return [value, setValue];
}
