'use client';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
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

/** A page sidebar that the desktop top bar's single leading toggle opens and collapses. */
export interface HeaderSidebarControl {
  expanded: boolean;
  /** The id of the sidebar element the toggle controls. */
  controls: string;
  /** Accessible name of the toggle, in the page's words. */
  label: string;
  onToggle(): void;
}

type RegisterHeaderSidebar = (control: HeaderSidebarControl | null) => void;

export const HeaderSidebarContext = createContext<RegisterHeaderSidebar | undefined>(undefined);

/**
 * Hands a page sidebar to the top bar's leading toggle, so the sidebar draws no collapse control of
 * its own. Returns false outside the Workshop header, where the page must keep its own control.
 */
export function useHeaderSidebarToggle(control: HeaderSidebarControl | null): boolean {
  const register = useContext(HeaderSidebarContext);
  const onToggle = control?.onToggle;
  const onToggleRef = useRef(onToggle);
  useLayoutEffect(() => { onToggleRef.current = onToggle; }, [onToggle]);
  const active = control !== null;
  const expanded = control?.expanded ?? false;
  const controls = control?.controls ?? '';
  const label = control?.label ?? '';
  useEffect(() => {
    if (!register || !active) return undefined;
    register({ expanded, controls, label, onToggle: () => onToggleRef.current?.() });
    return () => register(null);
  }, [register, active, expanded, controls, label]);
  return register !== undefined;
}
