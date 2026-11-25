'use client';

import type { ReactNode } from 'react';

import { shouldWithdrawWorkshopData } from '@daoyuan/workshop-client/data';

import { ManagementNavigationAccessProvider } from '../administration-navigation';
import { useAdministrationNavigation } from './hooks';

/**
 * Reads the viewer's management navigation once for every page beneath it, so the rail shows only
 * the destinations the account opens and the counts of their queues. A failed first read leaves the
 * rail as it was without one, a failed refresh keeps the last read, and a refused one (signed out,
 * another account) withdraws it; the pages report their own access.
 */
export function AdministrationNavigationData({ children }: Readonly<{ children: ReactNode }>) {
  const { data, error } = useAdministrationNavigation();
  return (
    <ManagementNavigationAccessProvider value={shouldWithdrawWorkshopData(error) ? undefined : data}>
      {children}
    </ManagementNavigationAccessProvider>
  );
}
