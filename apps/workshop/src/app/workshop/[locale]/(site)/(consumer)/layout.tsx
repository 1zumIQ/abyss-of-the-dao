import type { ReactNode } from 'react';

import { WorkshopPreviewProvider } from './_components/WorkshopPreviewProvider';
import { WorkshopConsumerRegistryProvider } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryProvider';

export default function WorkshopConsumerLayout({ children }: Readonly<{
  children: ReactNode;
}>) {
  return (
    <WorkshopConsumerRegistryProvider>
      <WorkshopPreviewProvider>
        {children}
      </WorkshopPreviewProvider>
    </WorkshopConsumerRegistryProvider>
  );
}
