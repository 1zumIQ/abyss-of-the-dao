import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { WorkshopHistoryTracker } from '@/modules/authoring/ui';
import { WorkshopTavernBridgeLifecycle } from '@/modules/local-preview/ui/session';
import {
  WorkshopBrowserAuthProvider,
  WorkshopDataScopeBridge,
  WorkshopShell,
} from '@/modules/shell/ui';

export default function WorkshopLayout({ children }: { children: ReactNode }) {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') notFound();
  return (
    <WorkshopBrowserAuthProvider>
      <WorkshopDataScopeBridge>
        <WorkshopTavernBridgeLifecycle />
        <WorkshopHistoryTracker />
        <WorkshopShell>{children}</WorkshopShell>
      </WorkshopDataScopeBridge>
    </WorkshopBrowserAuthProvider>
  );
}
