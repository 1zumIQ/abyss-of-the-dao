import type { ReactNode } from 'react';

import { WorkshopPreviewProvider } from '@/modules/local-preview/ui/session';

export default function WorkshopConsumerLayout({ children }: Readonly<{
  children: ReactNode;
}>) {
  return (
    <WorkshopPreviewProvider>
      {children}
    </WorkshopPreviewProvider>
  );
}
