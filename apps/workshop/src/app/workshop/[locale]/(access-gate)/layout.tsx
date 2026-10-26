import type { ReactNode } from 'react';

import { WorkshopBrowserAuthProvider } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

export default function WorkshopAccessGateLayout({ children }: { children: ReactNode }) {
  return (
    <WorkshopBrowserAuthProvider>
      <main className="l-container">{children}</main>
    </WorkshopBrowserAuthProvider>
  );
}
