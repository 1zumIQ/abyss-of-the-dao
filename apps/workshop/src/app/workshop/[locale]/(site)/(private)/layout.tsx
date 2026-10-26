import type { ReactNode } from 'react';

import { DataScopeBridge } from '@daoyuan/workshop-client/shell/DataScopeBridge';

export default function WorkshopPrivateLayout({ children }: Readonly<{
  children: ReactNode;
}>) {
  return (
    <DataScopeBridge>
      {children}
    </DataScopeBridge>
  );
}
