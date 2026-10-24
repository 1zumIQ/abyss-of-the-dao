'use client';

import type { ReactNode } from 'react';
import {
  NotificationProvider,
  type NotificationFailureReporting,
} from '@daoyuan/notifications/ui/notification-center';

import { useAuth } from '@/modules/auth/client/AuthProvider';
import { reportWikiClientFailure } from '@/platform/observability/client-failure';

/** Unexpected notification request failures, under the server record's ID when it sent one. */
const notificationFailureReporting: NotificationFailureReporting = {
  report: (error) => reportWikiClientFailure(error, `notifications_${error.operation}`, {
    ...(error.failureId === null ? {} : { failureId: error.failureId }),
    details: { stage: error.stage, code: error.code, httpStatus: error.status },
  }).failureId,
};

export function WikiNotificationProvider({ children }: { children: ReactNode }) {
  const { session, status, requireSession, expireSession } = useAuth();
  const scope = session?.sessionKey ?? null;
  return (
    <NotificationProvider
      mobileMediaQuery="(max-width: 45rem)"
      reporting={notificationFailureReporting}
      auth={{
        loading: scope === null && (status === 'unknown' || status === 'loading'),
        scope,
        onRequireLogin: () => { void requireSession(); },
        onSessionExpired: () => expireSession(),
      }}
    >
      {children}
    </NotificationProvider>
  );
}
