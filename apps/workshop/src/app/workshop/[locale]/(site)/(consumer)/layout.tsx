import type { ReactNode } from 'react';

import {
  PreviewPanel,
} from '@daoyuan/previewer/workshop/panel/PreviewPanel';
import {
  RegistryActionsProvider,
} from '@daoyuan/previewer/workshop/session/RegistryActionsProvider';
import { WorkshopPreviewProvider } from './_components/WorkshopPreviewProvider';
import {
  WorkshopConsumerRegistryProvider,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryProvider';

import '@daoyuan/registry/ui/registry.css';
import '@daoyuan/registry/ui/workshop-modal.css';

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
