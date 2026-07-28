import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { PreferenceStorageCodec } from '@/modules/catalog/preferences/domain';

export function useLocalStorageState<T>(
  key: string,
  initialValue: T,
  codec: PreferenceStorageCodec<T>,
): [T, Dispatch<SetStateAction<T>>, boolean] {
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
        const parsed = raw ? codec.safeDecodeJson(raw) : null;
        setValue(parsed?.success ? parsed.data.data : initialValueRef.current);
      } catch {
        setValue(initialValueRef.current);
      } finally {
        setHydratedKey(key);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [codec, key]);

  useEffect(() => {
    if (hydratedKey !== key) return;

    try {
      window.localStorage.setItem(key, codec.encodeJson(value));
    } catch {
      // Ignore quota or privacy-mode failures; UI state can remain in memory.
    }
  }, [codec, hydratedKey, key, value]);

  return [value, setValue, hydratedKey === key];
}
