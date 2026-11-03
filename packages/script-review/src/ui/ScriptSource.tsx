'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import useSWR from 'swr';

/** Reads a script's submitted text for its comments' surrounding lines; `null` when it has none. */
export type ScriptReviewSourceReader = (entryId: string) => Promise<string | null>;

const ScriptSourceContext = createContext<Readonly<{
  submissionId: string;
  read: ScriptReviewSourceReader;
}> | null>(null);

export function ScriptSourceProvider({ children, read, submissionId }: Readonly<{
  children: ReactNode;
  read: ScriptReviewSourceReader | undefined;
  submissionId: string;
}>) {
  const value = useMemo(() => (read === undefined ? null : { read, submissionId }), [read, submissionId]);
  return <ScriptSourceContext.Provider value={value}>{children}</ScriptSourceContext.Provider>;
}

/**
 * A script's submitted text, loaded once for all its comments: a submission's
 * snapshot never changes. `settled` stays false while the text may still come.
 */
export function useScriptSource(entryId: string, enabled: boolean): Readonly<{ source: string | null; settled: boolean }> {
  const context = useContext(ScriptSourceContext);
  const { data, error } = useSWR<string | null, unknown>(
    enabled && context !== null ? ['script-review-source', context.submissionId, entryId] : null,
    () => context!.read(entryId),
    { revalidateIfStale: false, revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false },
  );
  return {
    source: data ?? null,
    settled: !enabled || context === null || data !== undefined || error !== undefined,
  };
}
