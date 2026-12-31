import type { ReactNode } from 'react';

import { PreviewPanel } from '@daoyuan/previewer/workshop/panel/PreviewPanel';
import { WorkshopImageAdapterProvider } from '@/platform/image/client/provider';
import { RegistryActionsProvider } from '../_components/RegistryActionsProvider';
import { WorkshopSharingProvider } from '../_components/WorkshopSharingProvider';

import '@daoyuan/sharing/ui/share-dialog.css';
import '@daoyuan/sharing/ui/styles.css';
import '@daoyuan/registry/ui/registry.css';
import '@daoyuan/release-presentation/ui/workshop-modal.css';

export default function RegistryLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <WorkshopImageAdapterProvider>
      <WorkshopSharingProvider>
        <RegistryActionsProvider>{children}</RegistryActionsProvider>
      </WorkshopSharingProvider>
      <PreviewPanel />
    </WorkshopImageAdapterProvider>
  );
}
