import type { ReactNode } from 'react';

import { WorkshopDataScopeBridge } from '@/modules/shell/ui/WorkshopDataScopeBridge';

export default function WorkshopPrivateLayout({ children }: Readonly<{
  children: ReactNode;
}>) {
  return (
    <WorkshopDataScopeBridge>
      {children}
    </WorkshopDataScopeBridge>
  );
}
