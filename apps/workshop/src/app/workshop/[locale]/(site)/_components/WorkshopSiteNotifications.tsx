'use client';

import type { ReactNode } from 'react';
import { normalizeAuthReturnToLocation } from '@daoyuan/auth/contracts';
import {
  NotificationProvider,
  type NotificationFailureReporting,
} from '@daoyuan/notifications/ui/notification-center';
import {
  reportWorkshopClientFailure,
  workshopClientFailureDetails,
  workshopClientFailureHandle,
  type WorkshopClientFailureContext,
} from '@daoyuan/workshop-observability/browser-reporter';
import { formatWorkshopFailureDetails } from '@daoyuan/workshop-observability/support';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload-availability';

import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';

type NotificationRequestFailure = Parameters<NotificationFailureReporting['report']>[0];

/**
 * How a notification request failure is filed: under the notification
 * record's ID when it sent one. The center is no Workshop capability and no
 * Workshop handler answers it, so it stays under `observability`.
 */
function notificationFailureContext(error: NotificationRequestFailure): WorkshopClientFailureContext {
  return {
    subsystem: 'observability',
    operation: error.reportOperation,
    ...(error.failureId === null ? {} : { failureId: error.failureId }),
    ...(error.status === null ? {} : { httpStatus: error.status }),
    ...(error.rayId === null ? {} : { requestId: error.rayId }),
    httpCode: error.code,
    ...(error.outcome === null ? {} : { outcome: error.outcome }),
  };
}

/**
 * Unexpected notification request failures, and the diagnostic ID, copied
 * report and per-failure send of each failure the center shows; all read one
 * description.
 */
const notificationFailureReporting: NotificationFailureReporting = {
  report: (error) => reportWorkshopClientFailure(error, notificationFailureContext(error)),
  handle: (error) => workshopClientFailureHandle(error, notificationFailureContext(error)),
  format: ({ error }) => formatWorkshopFailureDetails(workshopClientFailureDetails(error, notificationFailureContext(error))),
};

/**
 * Binds the shared notification center to Workshop's browser session. The
 * center renders beside the page, outside the Workshop shell, so it declares
 * the deployment's diagnostics availability itself.
 */
export function WorkshopSiteNotifications({ children }: { children: ReactNode }) {
  const { snapshot, openSettings, facade } = useWorkshopBrowserAuth();
  const scope = snapshot.session?.sessionKey ?? null;
  return (
    <DiagnosticsUploadAvailability available={isWorkshopBrowserReportingAvailable()}>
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
    </DiagnosticsUploadAvailability>
  );
}
