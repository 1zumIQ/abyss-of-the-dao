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
