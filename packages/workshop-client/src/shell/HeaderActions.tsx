'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { MobileShellTopBarBack } from '@daoyuan/ui/mobile-shell';

export const HeaderActionsContext = createContext<
  HTMLDivElement | null | undefined
>(undefined);

/**
 * Projects desktop header actions (currently the Tavern close button) into the
 * right-side action slot rendered after the theme toggle. Falls back to inline
 * rendering outside Header so the controls remain usable in isolation.
 */
export function HeaderActions({ children }: { children?: ReactNode }) {
  const target = useContext(HeaderActionsContext);
  if (target === undefined) return children ? <>{children}</> : null;
  if (target) return createPortal(children, target);
  return null;
}

export const HeaderLeadingContext = createContext<HTMLDivElement | null | undefined>(undefined);

/** Page-owned back navigation: first in the desktop topbar, and in the mobile top bar's upper-left corner. */
export function HeaderLeading({ children }: { children: ReactNode }) {
  const target = useContext(HeaderLeadingContext);
  if (target === undefined) return children;
  return <>
    {target ? createPortal(children, target) : null}
    <MobileShellTopBarBack>{children}</MobileShellTopBarBack>
  </>;
}
