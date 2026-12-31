import type { ReactNode } from 'react';

import { isConsumerPreviewPublic } from '@/platform/registry/public-cache-policy';
import { WorkshopPreviewProvider } from './_components/WorkshopPreviewProvider';
import { WorkshopConsumerRegistryProvider } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryProvider';

export default function WorkshopConsumerLayout({ children }: Readonly<{
  children: ReactNode;
}>) {
  return (
    <WorkshopConsumerRegistryProvider publicPreview={isConsumerPreviewPublic()}>
      <WorkshopPreviewProvider>
        {children}
      </WorkshopPreviewProvider>
    </WorkshopConsumerRegistryProvider>
  );
}
