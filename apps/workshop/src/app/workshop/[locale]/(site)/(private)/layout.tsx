import type { ReactNode } from 'react';

import { DataScopeBridge } from '@/modules/shell/ui/DataScopeBridge';

export default function WorkshopPrivateLayout({ children }: Readonly<{
  children: ReactNode;
}>) {
  return (
    <DataScopeBridge>
      {children}
    </DataScopeBridge>
  );
}
