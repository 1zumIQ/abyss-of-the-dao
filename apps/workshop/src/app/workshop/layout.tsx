import type { ReactNode } from 'react';

import {
  WorkshopHistoryTracker,
} from '@/modules/authoring/ui/state/workshop-history-tracker';
import {
  WorkshopTavernConnectionBadgeSlot,
} from '@/modules/local-preview/ui/session/WorkshopTavernConnectionBadgeSlot';
import { WorkshopShell } from '@/modules/shell/ui/WorkshopShell';
import {
  WorkshopBrowserAuthProvider,
} from '@/modules/shell/ui/useWorkshopBrowserAuth';

export default function WorkshopLayout({ children }: { children: ReactNode }) {
  return (
    <WorkshopBrowserAuthProvider>
      <WorkshopHistoryTracker />
      <WorkshopShell
        headerAccessory={<WorkshopTavernConnectionBadgeSlot />}
      >
        {children}
      </WorkshopShell>
    </WorkshopBrowserAuthProvider>
  );
}
