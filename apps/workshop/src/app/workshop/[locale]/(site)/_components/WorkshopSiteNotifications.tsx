'use client';

import type { ReactNode } from 'react';
import { normalizeAuthReturnToLocation } from '@daoyuan/auth/contracts';
import {
  NotificationProvider,
  type NotificationFailureReporting,
} from '@daoyuan/notifications/ui/notification-center';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

/** Unexpected notification request failures, under the Wiki record's ID when it sent one. */
const notificationFailureReporting: NotificationFailureReporting = {
  report: (error) => reportWorkshopClientFailure(error, {
    subsystem: 'observability',
    operation: `notifications_${error.operation}`,
    ...(error.failureId === null ? {} : { failureId: error.failureId }),
    ...(error.status === null || error.status < 400 ? {} : { httpStatus: error.status }),
    httpCode: error.code,
    ...(error.writeOutcome === 'unconfirmed' ? { outcome: 'unknown' as const } : {}),
  }),
};

/** Binds the shared notification center to Workshop's browser session. */
export function WorkshopSiteNotifications({ children }: { children: ReactNode }) {
  const { snapshot, openSettings, facade } = useWorkshopBrowserAuth();
  const scope = snapshot.session?.sessionKey ?? null;
  return (
    <NotificationProvider reporting={notificationFailureReporting} auth={{
      loading: scope === null && snapshot.status === 'unknown',
      scope,
      onRequireLogin: () => {
        openSettings(normalizeAuthReturnToLocation(window.location) ?? '/workshop');
      },
      onSessionExpired: () => facade.expireSession(),
    }}>
      {children}
    </NotificationProvider>
  );
}
