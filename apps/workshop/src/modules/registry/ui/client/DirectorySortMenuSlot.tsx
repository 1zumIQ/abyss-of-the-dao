'use client';

import { createContext, useContext, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';

const SortMenuContext = createContext<readonly [HTMLDivElement | null, Dispatch<SetStateAction<HTMLDivElement | null>>] | null>(null);

/** The list owns sorting availability; the mobile menu only provides its placement. */
export function DirectorySortMenuProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const value = useMemo(() => [target, setTarget] as const, [target]);
  return <SortMenuContext.Provider value={value}>{children}</SortMenuContext.Provider>;
}

export function useDirectorySortMenuTarget() {
  return useContext(SortMenuContext)?.[1];
}

export function DirectorySortMenuContent({ children }: { children: ReactNode }) {
  const context = useContext(SortMenuContext);
  return context?.[0] ? createPortal(children, context[0]) : null;
}
