import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';
import type { ReactNode } from 'react';

import {
  WorkshopHistoryTracker,
} from '@daoyuan/editor/authoring/ui/state/workshop-history-tracker';
import {
  WorkshopTavernConnectionBadgeSlot,
} from '@daoyuan/previewer/workshop/session/WorkshopTavernConnectionBadgeSlot';
import {
  WorkshopBrowserAuthProvider,
} from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

import { WorkshopSiteNotifications } from './_components/WorkshopSiteNotifications';
import { WorkshopSiteShell } from './_components/WorkshopSiteShell';

export default function WorkshopLayout({ children }: { children: ReactNode }) {
  return (
    <WorkshopBrowserAuthProvider>
      <WorkshopSiteNotifications>
        <WorkshopHistoryTracker />
        <WorkshopSiteShell
          headerAccessory={<WorkshopTavernConnectionBadgeSlot reportingAvailable={isWorkshopBrowserReportingAvailable()} />}
        >
          {children}
        </WorkshopSiteShell>
      </WorkshopSiteNotifications>
    </WorkshopBrowserAuthProvider>
  );
}
