'use client';

import type { ReactNode } from 'react';
import {
  NotificationAdministrationHostProvider,
  NotificationAdministrationPage,
  type NotificationAdministrationHost,
} from '@daoyuan/notifications/administration/ui';
import { AdministrationPage, AdministrationReturnActions } from '@daoyuan/workshop-governance/administration/ui/admin-page';
import { workshopMutationFailureFactsDetails } from '@daoyuan/workshop-client/shell/client-http';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { LoginAction } from '@daoyuan/workshop-client/shell/LoginAction';
import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { readWorkshopFailureId } from '@daoyuan/workshop-observability/support';

function NotificationAdministrationFrame({ title, lead, actions, children }: Readonly<{
  title: string;
  lead: string;
  actions?: ReactNode;
  children: ReactNode;
}>) {
  return <AdministrationPage actions={actions} title={title} lead={lead} section="notifications">{children}</AdministrationPage>;
}

function NotificationAdministrationLogin() {
  return <LoginAction returnTo="/workshop/admin/notifications" />;
}

function useWorkshopSessionKey(): string | null {
  return useWorkshopBrowserAuth().snapshot.session?.sessionKey ?? null;
}

/** Workshop's administration frame, failure presentation, session and reporting. */
const workshopNotificationAdministrationHost: NotificationAdministrationHost = Object.freeze({
  apiPath: '/workshop/api/admin/notifications',
  Frame: NotificationAdministrationFrame,
  ReturnActions: AdministrationReturnActions,
  LoginAction: NotificationAdministrationLogin,
  FailureDetails,
  useSessionKey: useWorkshopSessionKey,
  describeFailure: workshopMutationFailureFactsDetails,
  readFailureId: readWorkshopFailureId,
  reportFailure: (error, context) => {
    reportWorkshopClientFailure(error, {
      subsystem: 'administration',
      operation: 'notification_request',
      ...context,
    }, { logToConsole: false });
  },
});

export function WorkshopNotificationAdministration({ accessFailure }: Readonly<{
  accessFailure?: 'loginRequired' | 'denied';
}>) {
  return (
    <NotificationAdministrationHostProvider host={workshopNotificationAdministrationHost}>
      <NotificationAdministrationPage accessFailure={accessFailure} />
    </NotificationAdministrationHostProvider>
  );
}
