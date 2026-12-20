import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';
import type { ReactNode } from 'react';

import {
  WorkshopHistoryTracker,
} from '@daoyuan/workshop-client/shell/WorkshopHistoryTracker';
import {
  WorkshopTavernConnectionBadgeSlot,
} from '@daoyuan/previewer/workshop/session/WorkshopTavernConnectionBadgeSlot';
import {
  WorkshopBrowserAuthProvider,
} from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import {
  WorkshopConsumerRegistryProvider,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryProvider';

import { WorkshopSiteNotifications } from './_components/WorkshopSiteNotifications';
import { WorkshopSiteShell } from './_components/WorkshopSiteShell';

export default function WorkshopLayout({ children }: { children: ReactNode }) {
  return (
    <WorkshopBrowserAuthProvider>
      <WorkshopConsumerRegistryProvider autoConnect={false}>
        <WorkshopSiteNotifications>
          <WorkshopHistoryTracker />
          <WorkshopSiteShell
            headerAccessory={<WorkshopTavernConnectionBadgeSlot reportingAvailable={isWorkshopBrowserReportingAvailable()} />}
          >
            {children}
          </WorkshopSiteShell>
        </WorkshopSiteNotifications>
      </WorkshopConsumerRegistryProvider>
    </WorkshopBrowserAuthProvider>
  );
}
