import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { PreferenceStorageCodec } from '@/features/preferences/preference-storage-codecs';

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

/** Why stored bytes cannot be read by this build, or `null` when they are absent or readable. */
export function unreadableStoredValue<T>(
  raw: string | null,
  codec: PreferenceStorageCodec<T>,
): LocalStorageIssue | null {
  return raw !== null && !codec.safeDecodeJson(raw).success
    ? classifyUnreadable(raw, codec.schemaVersion)
    : null;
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
  // Set by `replaceStored`: the next write may replace bytes this build cannot read.
  const replaceRequestedRef = useRef(false);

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

  // Another tab's write arrives as a `storage` event; this tab's own writes do not.
  useEffect(() => {
    if (hydratedKey !== key) return;
    const adopt = (event: StorageEvent) => {
      // A removed key keeps this tab's value: a later change writes it back.
      if (event.storageArea !== window.localStorage || event.key !== key || event.newValue === null) return;
      const raw = event.newValue;
      const parsed = codec.safeDecodeJson(raw);
      if (parsed.success) {
        const next = parsed.data.data;
        // The same stored value keeps its identity, so consumers do not rerender.
        setValue((current) => (codec.encodeJson(current) === codec.encodeJson(next) ? current : next));
        setIssue(null);
        setPreservedKey(null);
      } else if (preserveUnreadable) {
        setIssue(classifyUnreadable(raw, codec.schemaVersion));
        setPreservedKey(key);
      }
    };
    window.addEventListener('storage', adopt);
    return () => window.removeEventListener('storage', adopt);
  }, [codec, hydratedKey, key, preserveUnreadable]);

  useEffect(() => {
    if (hydratedKey !== key || preservedKey === key) return;

    const replace = replaceRequestedRef.current;
    replaceRequestedRef.current = false;
    // Another tab, possibly running a newer build, may have written since
    // hydration. Bytes this build cannot read are kept, not overwritten.
    let preserved: LocalStorageIssue | null = null;
    if (preserveUnreadable && !replace) {
      try {
        preserved = unreadableStoredValue(window.localStorage.getItem(key), codec);
      } catch {
        preserved = { kind: 'unavailable', operation: 'read' };
      }
    }
    let saved = false;
    if (preserved === null) {
      try {
        window.localStorage.setItem(key, codec.encodeJson(value));
        saved = true;
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The value stays in memory; the issue tells the owner it was not saved.
      } catch {}
    }
    // Publish the outcome like hydration does, outside the effect's own render pass.
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (preserved !== null) {
        setIssue(preserved);
        setPreservedKey(key);
        return;
      }
      setIssue((current) => {
        const writeFailed = current?.kind === 'unavailable' && current.operation === 'write';
        if (saved) return writeFailed ? null : current;
        return writeFailed ? current : { kind: 'unavailable', operation: 'write' };
      });
    });
    return () => {
      cancelled = true;
    };
  }, [codec, hydratedKey, key, preserveUnreadable, preservedKey, value]);

  const replaceStored = useCallback(() => {
    replaceRequestedRef.current = true;
    setPreservedKey(null);
    setIssue(null);
  }, []);

  // A stable status keeps context consumers from rerendering on unrelated renders.
  const status = useMemo(() => ({ issue, replaceStored }), [issue, replaceStored]);

  return [value, setValue, hydratedKey === key, status];
}
