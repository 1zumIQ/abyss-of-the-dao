import type { ReactNode } from 'react';

import {
  WorkshopHistoryTracker,
} from '@/modules/authoring/ui/state/workshop-history-tracker';
import {
  WorkshopTavernConnectionBadgeSlot,
} from '@/modules/local-preview/ui/session/WorkshopTavernConnectionBadgeSlot';
import { WorkshopShell } from '@/modules/shell/ui/WorkshopShell';
import { WorkshopNotificationProvider } from '@/modules/shell/ui/WorkshopNotificationProvider';
import {
  WorkshopBrowserAuthProvider,
} from '@/modules/shell/ui/useWorkshopBrowserAuth';

export default function WorkshopLayout({ children }: { children: ReactNode }) {
  return (
    <WorkshopBrowserAuthProvider>
      <WorkshopNotificationProvider>
        <WorkshopHistoryTracker />
        <WorkshopShell
          headerAccessory={<WorkshopTavernConnectionBadgeSlot />}
        >
          {children}
        </WorkshopShell>
      </WorkshopNotificationProvider>
    </WorkshopBrowserAuthProvider>
  );
}
