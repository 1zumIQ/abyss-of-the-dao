'use client';

import type { ReactNode } from 'react';

import { ManagementNavigationAccessProvider } from '../administration-navigation';
import { useAdministrationNavigation } from './hooks';

/**
 * Reads the viewer's management navigation once for every page beneath it, so the rail shows only
 * confirmed destinations and their queue counts. Pages report their own loading and access states.
 */
export function AdministrationNavigationData({ children }: Readonly<{ children: ReactNode }>) {
  const { data } = useAdministrationNavigation();
  return (
    <ManagementNavigationAccessProvider value={data}>
      {children}
    </ManagementNavigationAccessProvider>
  );
}
