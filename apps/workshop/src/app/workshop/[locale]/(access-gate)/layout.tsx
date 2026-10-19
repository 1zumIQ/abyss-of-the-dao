import type { ReactNode } from 'react';

import { WorkshopBrowserAuthProvider } from '@/modules/shell/ui/useWorkshopBrowserAuth';

export default function WorkshopAccessGateLayout({ children }: { children: ReactNode }) {
  return (
    <WorkshopBrowserAuthProvider>
      <main className="l-container">{children}</main>
    </WorkshopBrowserAuthProvider>
  );
}
