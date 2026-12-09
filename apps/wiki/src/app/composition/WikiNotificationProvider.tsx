'use client';

import type { ReactNode } from 'react';
import {
  NotificationProvider,
  type NotificationFailureReporting,
} from '@daoyuan/notifications/ui/notification-center';

import { useAuth } from '@daoyuan/auth/wiki/client';
import {
  formatWikiFailureReport,
  reportWikiClientFailure,
  wikiClientFailureHandle,
} from '@daoyuan/wiki-observability/client';

/**
 * Unexpected notification request failures, under the server record's ID when
 * it sent one. A failure the center shows keeps that ID for its copied report
 * and its per-failure send.
 */
const notificationFailureReporting: NotificationFailureReporting = {
  report: (error) => reportWikiClientFailure(error, `notifications_${error.operation}`, {
    ...(error.failureId === null ? {} : { failureId: error.failureId }),
    details: { stage: error.stage, code: error.code, httpStatus: error.status },
  }).failureId,
  handle: (error) => wikiClientFailureHandle(error, `notifications_${error.operation}`),
  format: formatWikiFailureReport,
};

export function WikiNotificationProvider({
  children,
  isEmbed,
}: {
  children: ReactNode;
  isEmbed: boolean;
}) {
  const { session, status, requireSession, expireSession } = useAuth();
  // Embeds have no notification entry: without a scope, shell hooks keep their
  // context but no account session, sockets or reads start.
  const scope = isEmbed ? null : session?.sessionKey ?? null;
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
