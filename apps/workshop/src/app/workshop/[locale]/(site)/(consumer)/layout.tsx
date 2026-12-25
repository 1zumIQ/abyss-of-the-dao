import type { ReactNode } from 'react';

import {
  PreviewPanel,
} from '@daoyuan/previewer/workshop/panel/PreviewPanel';
import {
  RegistryActionsProvider,
} from './_components/RegistryActionsProvider';
import { WorkshopSharingProvider } from './_components/WorkshopSharingProvider';
import { WorkshopPreviewProvider } from './_components/WorkshopPreviewProvider';
import { WorkshopConsumerRegistryProvider } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryProvider';

import '@daoyuan/registry/ui/registry.css';
import '@daoyuan/release-presentation/ui/workshop-modal.css';

export default function WorkshopConsumerLayout({ children }: Readonly<{
  children: ReactNode;
}>) {
  return (
    <WorkshopConsumerRegistryProvider>
      <WorkshopPreviewProvider>
        <WorkshopSharingProvider>
          <RegistryActionsProvider>{children}</RegistryActionsProvider>
        </WorkshopSharingProvider>
        <PreviewPanel />
      </WorkshopPreviewProvider>
    </WorkshopConsumerRegistryProvider>
  );
}
