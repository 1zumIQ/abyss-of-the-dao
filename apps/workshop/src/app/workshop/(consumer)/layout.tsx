import type { ReactNode } from 'react';

import { WorkshopPreviewPanel } from '@/modules/local-preview/ui/panel';
import { WorkshopPreviewProvider } from '@/modules/local-preview/ui/session';

export default function WorkshopConsumerLayout({ children }: Readonly<{
  children: ReactNode;
}>) {
  return (
    <WorkshopPreviewProvider>
      {children}
      <WorkshopPreviewPanel />
    </WorkshopPreviewProvider>
  );
}
