import type { ReactNode } from 'react';

import { AdministrationNavigationData } from '@daoyuan/workshop-administration/ui/data/AdministrationNavigationData';

import { requireWorkshopZone } from '@/app/workshop/_lib/private-page-loader';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const revalidate = 0;

export default function WorkshopAdministrationLayout({ children }: Readonly<{
  children: ReactNode;
}>) {
  requireWorkshopZone();
  return <AdministrationNavigationData>{children}</AdministrationNavigationData>;
}
