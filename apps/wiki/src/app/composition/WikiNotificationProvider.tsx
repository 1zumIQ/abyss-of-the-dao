'use client';

import type { ReactNode } from 'react';
import { MOBILE_MODAL_QUERY } from '@daoyuan/modal/vertical-cover';
import {
  NotificationProvider,
  type NotificationFailureReporting,
} from '@daoyuan/notifications/ui/notification-center';

import { useAuth } from '@daoyuan/auth/wiki/client';
import {
  formatWikiFailureReport,
  reportWikiClientFailure,
  wikiClientFailureHandle,
  type WikiClientFailureContext,
} from '@daoyuan/wiki-observability/client';

type NotificationFailure = Parameters<NotificationFailureReporting['report']>[0];

/**
 * A failed notification request under the server record's ID, when it sent
 * one. The error states its stage and reason itself.
 */
function notificationFailureContext(error: NotificationFailure): WikiClientFailureContext {
  return {
    operation: error.reportOperation,
    outcome: error.outcome ?? undefined,
    failureId: error.failureId,
    httpStatus: error.status,
    requestId: error.rayId,
    details: { code: error.code },
  };
}

const notificationFailureReporting: NotificationFailureReporting = {
  report: (error) => reportWikiClientFailure(error, notificationFailureContext(error)),
  handle: (error) => wikiClientFailureHandle(error, notificationFailureContext(error)),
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
      mobileMediaQuery={MOBILE_MODAL_QUERY}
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
