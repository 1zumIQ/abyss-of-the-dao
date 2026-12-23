import type { ReactNode } from 'react';

import { WorkshopBrowserAuthProvider } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

import { WORKSHOP_UNLISTED_METADATA } from '@/app/workshop/_lib/workshop-metadata';

export const metadata = WORKSHOP_UNLISTED_METADATA;

export default function WorkshopAccessGateLayout({ children }: { children: ReactNode }) {
  return (
    <WorkshopBrowserAuthProvider>
      <main className="l-container">{children}</main>
    </WorkshopBrowserAuthProvider>
  );
}
