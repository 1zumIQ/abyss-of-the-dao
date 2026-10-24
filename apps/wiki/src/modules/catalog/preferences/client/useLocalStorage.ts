import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { PreferenceStorageCodec } from '@/modules/catalog/preferences/domain';

/**
 * Why a stored value is not the one in memory. `unreadable` and a failed read
 * keep the stored bytes when the hook preserves them; a failed write means the
 * current value exists only in this page.
 */
export type LocalStorageIssue =
  | Readonly<{ kind: 'unavailable'; operation: 'read' | 'write' }>
  | Readonly<{
    kind: 'unreadable';
    reason: 'malformed-json' | 'invalid' | 'future-version';
    /** The stored Envelope's version, when it named one. */
    schemaVersion: number | null;
    byteLength: number;
  }>;

export type LocalStorageStatus = Readonly<{
  issue: LocalStorageIssue | null;
  /** Writes the in-memory value over a preserved stored value. */
  replaceStored(): void;
}>;

type LocalStorageOptions = Readonly<{
  /**
   * Keep a stored value that cannot be read instead of writing the initial
   * value over it, until `replaceStored` is called.
   */
  preserveUnreadable?: boolean;
}>;

function classifyUnreadable(raw: string, currentSchemaVersion: number): LocalStorageIssue {
  const byteLength = new TextEncoder().encode(raw).byteLength;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { kind: 'unreadable', reason: 'malformed-json', schemaVersion: null, byteLength };
  }
  const schemaVersion = typeof parsed === 'object' && parsed !== null && 'schemaVersion' in parsed
    && typeof parsed.schemaVersion === 'number' && Number.isSafeInteger(parsed.schemaVersion)
    ? parsed.schemaVersion
    : null;
  return {
    kind: 'unreadable',
    reason: schemaVersion !== null && schemaVersion > currentSchemaVersion ? 'future-version' : 'invalid',
    schemaVersion,
    byteLength,
  };
}

export function useLocalStorageState<T>(
  key: string,
  initialValue: T,
  codec: PreferenceStorageCodec<T>,
  { preserveUnreadable = false }: LocalStorageOptions = {},
): [T, Dispatch<SetStateAction<T>>, boolean, LocalStorageStatus] {
  const initialValueRef = useRef(initialValue);
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  const [value, setValue] = useState<T>(initialValue);
  const [issue, setIssue] = useState<LocalStorageIssue | null>(null);
  const [preservedKey, setPreservedKey] = useState<string | null>(null);

  useEffect(() => {
    initialValueRef.current = initialValue;
  }, [initialValue]);

  useEffect(() => {
    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) return;

      let raw: string | null;
      try {
        raw = window.localStorage.getItem(key);
      } catch {
        setValue(initialValueRef.current);
        setIssue({ kind: 'unavailable', operation: 'read' });
        // A value that could not be read may still exist.
        setPreservedKey(preserveUnreadable ? key : null);
        setHydratedKey(key);
        return;
      }

      const parsed = raw ? codec.safeDecodeJson(raw) : null;
      if (raw && !parsed?.success) {
        setValue(initialValueRef.current);
        setIssue(classifyUnreadable(raw, codec.schemaVersion));
        setPreservedKey(preserveUnreadable ? key : null);
      } else {
        setValue(parsed?.success ? parsed.data.data : initialValueRef.current);
        setIssue(null);
        setPreservedKey(null);
      }
      setHydratedKey(key);
    });

    return () => {
      cancelled = true;
    };
  }, [codec, key, preserveUnreadable]);

  useEffect(() => {
    if (hydratedKey !== key || preservedKey === key) return;

    let saved: boolean;
    try {
      window.localStorage.setItem(key, codec.encodeJson(value));
      saved = true;
    } catch {
      // The value stays in memory; the issue tells the owner it was not saved.
      saved = false;
    }
    // Publish the outcome like hydration does, outside the effect's own render pass.
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setIssue((current) => {
        const writeFailed = current?.kind === 'unavailable' && current.operation === 'write';
        if (saved) return writeFailed ? null : current;
        return writeFailed ? current : { kind: 'unavailable', operation: 'write' };
      });
    });
    return () => {
      cancelled = true;
    };
  }, [codec, hydratedKey, key, preservedKey, value]);

  const replaceStored = useCallback(() => {
    setPreservedKey(null);
    setIssue(null);
  }, []);

  // A stable status keeps context consumers from rerendering on unrelated renders.
  const status = useMemo(() => ({ issue, replaceStored }), [issue, replaceStored]);

  return [value, setValue, hydratedKey === key, status];
}
