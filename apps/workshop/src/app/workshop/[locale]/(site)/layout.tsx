import '../../../site.css';
import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';
import type { ReactNode } from 'react';

import { ToastProvider } from '@daoyuan/ui/toast';
import {
  WorkshopHistoryTracker,
} from '@daoyuan/workshop-client/shell/WorkshopHistoryTracker';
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
    // Embeds and access gates raise no toast, so only the site loads the toast system. It is outermost
    // so its document guard is installed before any site modal listens.
    <ToastProvider limit={5}>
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
    </ToastProvider>
  );
}
