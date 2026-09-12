'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export const WorkshopHeaderActionsContext = createContext<
  HTMLDivElement | null | undefined
>(undefined);

/**
 * Projects desktop header actions (currently the Tavern close button) into the
 * right-side action slot rendered after the theme toggle. Falls back to inline
 * rendering outside WorkshopHeader so the controls remain usable in isolation.
 */
export function WorkshopHeaderActions({ children }: { children?: ReactNode }) {
  const target = useContext(WorkshopHeaderActionsContext);
  if (target === undefined) return children ? <>{children}</> : null;
  if (target) return createPortal(children, target);
  return null;
}

export const WorkshopHeaderLeadingContext = createContext<HTMLDivElement | null | undefined>(undefined);

/** Page-owned navigation occupies the desktop topbar; mobile keeps its inline back link. */
export function WorkshopHeaderLeading({ children }: { children: ReactNode }) {
  const target = useContext(WorkshopHeaderLeadingContext);
  if (target === undefined) return children;
  return <>
    {target ? createPortal(children, target) : null}
    <div className="c-workshop-mobile-back">{children}</div>
  </>;
}
