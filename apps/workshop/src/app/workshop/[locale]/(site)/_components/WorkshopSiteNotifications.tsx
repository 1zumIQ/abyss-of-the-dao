'use client';

import type { ReactNode } from 'react';
import { normalizeAuthReturnToLocation } from '@daoyuan/auth/contracts';
import {
  NotificationProvider,
  type NotificationFailureReporting,
} from '@daoyuan/notifications/ui/notification-center';
import {
  reportWorkshopClientFailure,
  workshopClientFailureHandle,
  type WorkshopClientFailureContext,
} from '@daoyuan/workshop-observability/browser-reporter';
import { formatWorkshopFailureDetails } from '@daoyuan/workshop-observability/support';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload';

import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';

type NotificationRequestFailure = Parameters<NotificationFailureReporting['report']>[0];

/** How a notification request failure is filed: under the Wiki record's ID when it sent one. */
function notificationFailureContext(error: NotificationRequestFailure): WorkshopClientFailureContext {
  return {
    subsystem: 'observability',
    operation: `notifications_${error.operation}`,
    ...(error.failureId === null ? {} : { failureId: error.failureId }),
    ...(error.status === null || error.status < 400 ? {} : { httpStatus: error.status }),
    httpCode: error.code,
    ...(error.writeOutcome === 'unconfirmed' ? { outcome: 'unknown' as const } : {}),
  };
}

/**
 * Unexpected notification request failures, and the diagnostic ID and
 * per-failure send of each failure the center shows; both use one ID.
 */
const notificationFailureReporting: NotificationFailureReporting = {
  report: (error) => reportWorkshopClientFailure(error, notificationFailureContext(error)),
  handle: (error) => workshopClientFailureHandle(error, notificationFailureContext(error)),
  format: (input) => formatWorkshopFailureDetails({
    failureId: input.reference,
    serverFailureId: input.serverFailureId,
    occurredAt: input.time instanceof Date ? input.time.getTime() : input.time,
    operation: input.operation,
    stage: input.stage,
    reason: input.reason,
    code: input.code,
    outcome: input.outcome,
    httpStatus: input.httpStatus,
    requestId: input.rayId,
    actionId: input.actionId,
    error: input.error,
  }),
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
