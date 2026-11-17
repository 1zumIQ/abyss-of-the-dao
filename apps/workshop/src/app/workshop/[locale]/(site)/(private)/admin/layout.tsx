import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { AdministrationNavigationData } from '@daoyuan/workshop-governance/administration/ui/data/AdministrationNavigationData';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const revalidate = 0;
export const metadata: Metadata = {
  robots: { index: false, follow: false, noarchive: true },
};

export default function WorkshopAdministrationLayout({ children }: Readonly<{
  children: ReactNode;
}>) {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') notFound();
  return <AdministrationNavigationData>{children}</AdministrationNavigationData>;
}
