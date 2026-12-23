import type { ReactNode } from 'react';

import { DataScopeBridge } from '@daoyuan/workshop-client/shell/DataScopeBridge';

import { WORKSHOP_UNLISTED_METADATA } from '@/app/workshop/_lib/workshop-metadata';

export const metadata = WORKSHOP_UNLISTED_METADATA;

export default function WorkshopPrivateLayout({ children }: Readonly<{
  children: ReactNode;
}>) {
  return (
    <DataScopeBridge>
      {children}
    </DataScopeBridge>
  );
}
