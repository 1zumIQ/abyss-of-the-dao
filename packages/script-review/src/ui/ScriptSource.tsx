'use client';

import { createContext, useContext, useMemo, type ComponentType, type ReactNode } from 'react';

export type ScriptReviewSourceProps = Readonly<{
  submissionId: string;
  entryId: string;
  /** Undefined while pending, null when no source is available. */
  children(source: string | null | undefined): ReactNode;
}>;

type Source = ComponentType<ScriptReviewSourceProps>;
const ScriptSourceContext = createContext<Readonly<{ submissionId: string; Source: Source }> | null>(null);

export function ScriptSourceProvider({ children, source, submissionId }: Readonly<{
  children: ReactNode;
  source: Source | undefined;
  submissionId: string;
}>) {
  const value = useMemo(() => (source ? { submissionId, Source: source } : null), [source, submissionId]);
  return <ScriptSourceContext.Provider value={value}>{children}</ScriptSourceContext.Provider>;
}

/** Original comments use the host's entry read. Derived views have only the stored excerpts. */
export function ScriptSource({ entryId, children }: Pick<ScriptReviewSourceProps, 'entryId' | 'children'>) {
  const context = useContext(ScriptSourceContext);
  if (!context) return children(null);
  return <context.Source submissionId={context.submissionId} entryId={entryId}>{children}</context.Source>;
}
