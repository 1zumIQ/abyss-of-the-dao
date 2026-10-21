import type { ReactNode } from 'react';

import {
  PreviewPanel,
} from '@/modules/local-preview/ui/panel/PreviewPanel';
import {
  RegistryActionsProvider,
} from '@/modules/local-preview/ui/session/RegistryActionsProvider';
import {
  WorkshopPreviewProvider,
} from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import {
  WorkshopConsumerRegistryProvider,
} from '@/modules/registry/ui/client/session/WorkshopConsumerRegistryProvider';

import '@/modules/registry/ui/registry.css';
import '@/modules/registry/ui/workshop-modal.css';

export default function WorkshopConsumerLayout({ children }: Readonly<{
  children: ReactNode;
}>) {
  return (
    <WorkshopConsumerRegistryProvider>
      <WorkshopPreviewProvider>
        <RegistryActionsProvider>{children}</RegistryActionsProvider>
        <PreviewPanel />
      </WorkshopPreviewProvider>
    </WorkshopConsumerRegistryProvider>
  );
}
