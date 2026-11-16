'use client';

import type { ComponentProps } from 'react';
import type { Route } from 'next';
import { X } from 'lucide-react';
import { SideDrawer, SideDrawerClose } from '@daoyuan/ui/side-drawer';
import {
  NotificationAdministrationHostProvider,
  NotificationAdministrationPage,
  type NotificationAdministrationHost,
} from '@daoyuan/notifications/administration/ui';
import { AdministrationPage, AdministrationReturnActions } from '@daoyuan/workshop-governance/administration/ui/admin-page';
import { publisherAdministrationDetailRoute } from '@daoyuan/workshop-governance/administration/routes';
import { ManagementLoading } from '@daoyuan/workshop-governance/administration/ui/management-loading';
// The notification lists draw the shared administration list classes; the frame brings the tabs'.
import '@daoyuan/workshop-governance/administration/ui/administration-list.css';
import { workshopMutationFailureFactsDetails } from '@daoyuan/workshop-client/shell/client-http';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { LoginAction } from '@daoyuan/workshop-client/shell/LoginAction';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import { WorkshopSideDrawerContent, WorkshopSideDrawerTitle } from '@daoyuan/workshop-client/shell/WorkshopOverlay';
import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { readWorkshopFailureId } from '@daoyuan/workshop-observability/support';

import styles from './notification-administration.module.css';

const NOTIFICATIONS_PATH = '/workshop/admin/notifications';

/** The administration frame; a page opened from a list (New message) names it in the crumbs. */
function NotificationAdministrationFrame({ title, lead, actions, parent, children }: ComponentProps<NotificationAdministrationHost['Frame']>) {
  return <AdministrationPage
    actions={actions}
    crumbs={parent ? [{ label: parent.label, href: `${NOTIFICATIONS_PATH}${parent.search}` as Route }] : undefined}
    lead={lead}
    section="notifications"
    title={title}
  >{children}</AdministrationPage>;
}

/**
 * One message of a long list in the Workshop's side drawer, so the list keeps its place: the head
 * with its close button, a scrolling body and the actions pinned to the foot.
 */
function NotificationAdministrationDrawer({ open, onOpenChange, eyebrow, title, closeLabel, footer, children }: ComponentProps<NotificationAdministrationHost['Drawer']>) {
  return (
    <SideDrawer open={open} onOpenChange={(next) => onOpenChange(next)} swipeDirection="right">
      <WorkshopSideDrawerContent aria-label={title} className={styles.drawer} showCloseButton={false}>
        <div className={styles.head}>
          <div className={styles.heading}>
            {eyebrow ? <span className={`c-section-label ${styles.eyebrow}`}>{eyebrow}</span> : null}
            <WorkshopSideDrawerTitle>{title}</WorkshopSideDrawerTitle>
          </div>
          <SideDrawerClose render={<button aria-label={closeLabel} className="c-admin-icon-button" type="button"><X aria-hidden="true" /></button>} />
        </div>
        <div className={`c-scroll-region ${styles.body}`} data-vaul-no-drag>{children}</div>
        {footer ? <div className={styles.foot}>{footer}</div> : null}
      </WorkshopSideDrawerContent>
    </SideDrawer>
  );
}

/** A recipient's name opens their account page when the ID is a Workshop publisher's. */
function NotificationAdministrationPersonLink({ publisherId, className, children }: ComponentProps<NonNullable<NotificationAdministrationHost['PersonLink']>>) {
  let href: Route;
  try { href = publisherAdministrationDetailRoute(publisherId); } catch { return <span className={className}>{children}</span>; }
  return <NavigationLink className={className} href={href}>{children}</NavigationLink>;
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
  PersonLink: NotificationAdministrationPersonLink,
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
