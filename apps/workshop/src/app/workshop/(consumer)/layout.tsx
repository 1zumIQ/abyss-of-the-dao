import type { ReactNode } from 'react';

import {
  WorkshopPreviewPanel,
} from '@/modules/local-preview/ui/panel/WorkshopPreviewPanel';
import {
  WorkshopPreviewProvider,
} from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import {
  WorkshopConsumerRegistryProvider,
} from '@/modules/registry/ui/client/session/WorkshopConsumerRegistryProvider';

import '@/modules/local-preview/ui/local-preview.css';
import '@/modules/registry/ui/registry.css';
import '@/modules/registry/ui/workshop-modal.css';

export default function WorkshopConsumerLayout({ children }: Readonly<{
  children: ReactNode;
}>) {
  return (
    <WorkshopConsumerRegistryProvider>
      <WorkshopPreviewProvider>
        {children}
        <WorkshopPreviewPanel />
      </WorkshopPreviewProvider>
    </WorkshopConsumerRegistryProvider>
  );
}
