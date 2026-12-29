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

/** Keep the stored version alongside the decoded value to migrate only historical bytes. */
function readPreference<T>(raw: string, codec: PreferenceStorageCodec<T>):
  | { value: T; migrate: boolean; issue?: never }
  | { issue: LocalStorageIssue } {
  const unreadable = (reason: Extract<LocalStorageIssue, { kind: 'unreadable' }>['reason'], schemaVersion: number | null) => ({
    issue: { kind: 'unreadable', reason, schemaVersion, byteLength: new TextEncoder().encode(raw).byteLength },
  } as const);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return unreadable('malformed-json', null);
  }
  const schemaVersion = typeof parsed === 'object' && parsed !== null && 'schemaVersion' in parsed
    && typeof parsed.schemaVersion === 'number' && Number.isSafeInteger(parsed.schemaVersion)
    ? parsed.schemaVersion
    : null;
  const decoded = codec.safeDecode(parsed);
  if (decoded.success) return { value: decoded.data.data, migrate: schemaVersion !== codec.schemaVersion };
  return unreadable(schemaVersion !== null && schemaVersion > codec.schemaVersion ? 'future-version' : 'invalid', schemaVersion);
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
  // Record the origin alongside the rendered value, even if storage events arrive in quick succession.
  const [edited, setEdited] = useState(false);
  const stored = useRef<string | null>(null);
  // Set by `replaceStored`: the next write may replace bytes this build cannot read.
  const replaceRequestedRef = useRef(false);

  useEffect(() => {
    initialValueRef.current = initialValue;
  }, [initialValue]);

  const save = useCallback((next: T): LocalStorageIssue | null => {
    try {
      const raw = codec.encodeJson(next);
      window.localStorage.setItem(key, raw);
      stored.current = raw;
      return null;
    } catch {
      stored.current = null;
      return { kind: 'unavailable', operation: 'write' };
    }
  }, [codec, key]);

  useEffect(() => {
    let cancelled = false;

    const read = (hydrate: boolean) => {
      let raw: string | null;
      try {
        raw = window.localStorage.getItem(key);
      } catch {
        stored.current = null;
        if (hydrate) setValue(initialValueRef.current);
        setIssue({ kind: 'unavailable', operation: 'read' });
        // A value that could not be read may still exist.
        if (preserveUnreadable) setPreservedKey(key);
        return;
      }
      // A removed key keeps this tab's value until a local edit.
      if (!hydrate && (raw === null || raw === stored.current)) return;
      const parsed = raw === null ? null : readPreference(raw, codec);
      if (parsed?.issue && preserveUnreadable) {
        stored.current = null;
        if (hydrate) setValue(initialValueRef.current);
        setIssue(parsed.issue);
        setPreservedKey(key);
        return;
      }
      if (!hydrate && parsed?.issue) return;
      const next = parsed === null || parsed.issue ? initialValueRef.current : parsed.value;
      stored.current = raw;
      // Seed new visitors and repair or migrate older settings once. Adopting another tab's value never writes.
      const writeIssue = hydrate && (!parsed || parsed.issue || parsed.migrate) ? save(next) : null;
      setValue(next);
      setEdited(false);
      setIssue(writeIssue ?? parsed?.issue ?? null);
      setPreservedKey(null);
    };
    queueMicrotask(() => {
      if (cancelled) return;
      read(true);
      setHydratedKey(key);
    });
    // The event can be older than a subsequent write in another tab.
    const adopt = (event: StorageEvent) => {
      if (event.key === key && event.storageArea === window.localStorage) read(false);
    };
    window.addEventListener('storage', adopt);
    return () => {
      cancelled = true;
      window.removeEventListener('storage', adopt);
    };
  }, [codec, key, preserveUnreadable, save]);

  useEffect(() => {
    if (hydratedKey !== key || preservedKey === key) return;

    const replace = replaceRequestedRef.current;
    replaceRequestedRef.current = false;
    if (!replace && !edited) return;
    // Another tab, possibly running a newer build, may have written since
    // hydration. Bytes this build cannot read are kept, not overwritten.
    let preserved: LocalStorageIssue | null = null;
    if (preserveUnreadable && !replace) {
      try {
        const raw = window.localStorage.getItem(key);
        if (raw !== null && raw !== stored.current) preserved = readPreference(raw, codec).issue ?? null;
      } catch {
        preserved = { kind: 'unavailable', operation: 'read' };
      }
    }
    const outcome = preserved ?? save(value);
    // Publish the outcome like hydration does, outside the effect's own render pass.
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (preserved !== null) {
        stored.current = null;
        setPreservedKey(key);
      }
      setIssue(outcome);
    });
    return () => {
      cancelled = true;
    };
  }, [codec, edited, hydratedKey, key, preserveUnreadable, preservedKey, save, value]);

  const edit = useCallback((update: SetStateAction<T>) => {
    setValue(update);
    setEdited(true);
  }, []);

  const replaceStored = useCallback(() => {
    replaceRequestedRef.current = true;
    setPreservedKey(null);
    setIssue(null);
  }, []);

  // A stable status keeps context consumers from rerendering on unrelated renders.
  const status = useMemo(() => ({ issue, replaceStored }), [issue, replaceStored]);

  return [value, edit, hydratedKey === key, status];
}
