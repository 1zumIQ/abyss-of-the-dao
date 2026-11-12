'use client';

import { createContext, useContext } from 'react';

/**
 * The lore shell's own navigation, which shows the reader's pending state;
 * null outside a shell. Term-popover actions follow their links through it.
 */
export const LoreShellNavigationContext = createContext<((href: string) => void) | null>(null);

export function useLoreShellNavigation(): ((href: string) => void) | undefined {
  return useContext(LoreShellNavigationContext) ?? undefined;
}
