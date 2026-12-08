'use client';

import type { ComponentProps } from 'react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import { SideDrawer, SideDrawerClose } from '@daoyuan/ui/side-drawer';
import {
  NotificationAdministrationHostProvider,
  NotificationAdministrationPage,
  type NotificationAdministrationFailureFacts,
  type NotificationAdministrationHost,
} from '@daoyuan/notifications/administration/ui';
import { AdministrationPage } from '@daoyuan/workshop-administration/ui/admin-page';
import { AdministrationDataFailure, AdministrationStaleData } from '@daoyuan/workshop-administration/ui/data/AdministrationDataState';
import { publisherAdministrationDetailRoute } from '@daoyuan/workshop-administration/routes';
import { ManagementLoading } from '@daoyuan/workshop-administration/ui/management-loading';
// The notification lists draw the shared administration list classes; the frame brings the tabs'.
import '@daoyuan/workshop-administration/ui/administration-list.css';
import { withWorkshopFailureUpload, workshopMutationFailureFactsDetails } from '@daoyuan/workshop-client/shell/client-http';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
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

const workshopDataErrors = new WeakMap<NotificationAdministrationFailureFacts, WorkshopDataError>();

/**
 * A notification request's facts as the Workshop data error the administration states read: one
 * per failure, so every surface showing it, its report and its per-failure send share one
 * diagnostic ID across renders.
 */
function workshopDataErrorOf(failure: NotificationAdministrationFailureFacts): WorkshopDataError {
  const known = workshopDataErrors.get(failure);
  if (known !== undefined) return known;
  const kind = failure.stage === 'response' || failure.stage === 'result' ? 'decode'
    : failure.status === null ? 'network' : 'http';
  const error = new WorkshopDataError(kind, failure.code ?? 'Notification request failed', failure.status, failure.code, null, failure.failureId);
  workshopDataErrors.set(failure, error);
  return error;
}

/** How a failed administration request is filed, as the client reports an unavailable one. */
const NOTIFICATION_REQUEST_REPORT = { subsystem: 'administration', operation: 'notification_request' } as const;

/** The administration pages' own failure, sign-in and not-allowed states, in the frame. */
function NotificationAdministrationDataFailure({ failure, onRetry }: ComponentProps<NotificationAdministrationHost['DataFailure']>) {
  const router = useRouter();
  return <AdministrationDataFailure
    error={workshopDataErrorOf(failure)}
    reset={onRetry ?? (() => router.refresh())}
    returnTo={NOTIFICATIONS_PATH}
  />;
}

/** The administration pages' note over a list whose refresh failed. */
function NotificationAdministrationStaleData({ failure, subject, onRetry, children }: ComponentProps<NotificationAdministrationHost['StaleData']>) {
  return <AdministrationStaleData error={failure} reset={onRetry} stale={{ subject }}>{children}</AdministrationStaleData>;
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
  DataFailure: NotificationAdministrationDataFailure,
  StaleData: NotificationAdministrationStaleData,
  FailureDetails,
  useSessionKey: useWorkshopSessionKey,
  // Keyed on the failure's data error, so these details, the data failure states and the
  // report share one reference; the upload sends the request's own error.
  describeFailure: (failure, operation) => withWorkshopFailureUpload(
    { ...workshopMutationFailureFactsDetails(failure, operation), error: failure },
    workshopDataErrorOf(failure),
    NOTIFICATION_REQUEST_REPORT,
  ),
  readFailureId: readWorkshopFailureId,
  reportFailure: (error, context) => {
    reportWorkshopClientFailure(workshopDataErrorOf(error), { ...NOTIFICATION_REQUEST_REPORT, ...context }, {
      logToConsole: false,
      capture: error,
    });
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
