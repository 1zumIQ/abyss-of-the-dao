'use client';

import type { ComponentProps, ReactNode } from 'react';
import { SideDrawer } from '@daoyuan/ui/side-drawer';
import {
  NotificationAdministrationHostProvider,
  NotificationAdministrationPage,
  type NotificationAdministrationHost,
} from '@daoyuan/notifications/administration/ui';
import { AdministrationPage, AdministrationReturnActions } from '@daoyuan/workshop-governance/administration/ui/admin-page';
import { ManagementLoading } from '@daoyuan/workshop-governance/administration/ui/management-loading';
// The notification lists draw the shared administration list classes; the frame brings the tabs'.
import '@daoyuan/workshop-governance/administration/ui/administration-list.css';
import { workshopMutationFailureFactsDetails } from '@daoyuan/workshop-client/shell/client-http';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { LoginAction } from '@daoyuan/workshop-client/shell/LoginAction';
import {
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
  WorkshopSideDrawerContent,
  WorkshopSideDrawerTitle,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';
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

/** One message of a long list in the Workshop's side drawer, so the list keeps its place. */
function NotificationAdministrationDrawer({ open, onOpenChange, eyebrow, title, closeLabel, footer, children }: ComponentProps<NotificationAdministrationHost['Drawer']>) {
  return (
    <SideDrawer open={open} onOpenChange={(next) => onOpenChange(next)} swipeDirection="right">
      <WorkshopSideDrawerContent aria-label={title} closeLabel={closeLabel}>
        <WorkshopOverlayHeader>
          {eyebrow ? <span className="c-section-label">{eyebrow}</span> : null}
          <WorkshopSideDrawerTitle>{title}</WorkshopSideDrawerTitle>
        </WorkshopOverlayHeader>
        <WorkshopOverlayBody>{children}</WorkshopOverlayBody>
        {footer ? <WorkshopOverlayFooter>{footer}</WorkshopOverlayFooter> : null}
      </WorkshopSideDrawerContent>
    </SideDrawer>
  );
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
  Loading: ManagementLoading,
  Drawer: NotificationAdministrationDrawer,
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
