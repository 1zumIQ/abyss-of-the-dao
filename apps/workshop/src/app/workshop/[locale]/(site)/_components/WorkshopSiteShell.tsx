'use client';
import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';

import {
  NotificationBell,
  useNotificationMenuItem,
  useNotificationUnreadCount,
} from '@daoyuan/notifications/ui/notification-center';
import { useTavernMigrationSettingsSection } from '@daoyuan/previewer/workshop/maintenance/useTavernMigrationSettingsSection';
import { HeaderSearch } from '@daoyuan/registry/ui/client/directory/HeaderSearch';
import { WorkshopShell } from '@daoyuan/workshop-client/shell/WorkshopShell';
import type { Route } from 'next';
import { useMemo, type ReactNode } from 'react';

import { readCurrentCardManifest } from './current-card-manifest';
import {
  isDirectoryListing,
  useWorkshopSiteNavigation,
  useWorkshopSitePathname,
} from './site-navigation';

/** Workshop's shell with its site navigation, directory search and notifications. */
export function WorkshopSiteShell({
  children,
  headerAccessory,
}: Readonly<{
  children: ReactNode;
  headerAccessory?: ReactNode;
}>) {
  const pathname = useWorkshopSitePathname();
  const navigation = useWorkshopSiteNavigation();
  const notificationMenuItem = useNotificationMenuItem();
  const notificationUnreadCount = useNotificationUnreadCount();
  const mobileMenuItems = useMemo(() => [notificationMenuItem], [notificationMenuItem]);
  const reportingAvailable = isWorkshopBrowserReportingAvailable();
  // Tavern embeds manage Workshop installations from Settings; elsewhere there is no section.
  const migrationSection = useTavernMigrationSettingsSection(reportingAvailable, readCurrentCardManifest);
  const accountSettingsSections = useMemo(
    () => (migrationSection === null ? undefined : [migrationSection]),
    [migrationSection],
  );
  return (
    <WorkshopShell
      reportingAvailable={reportingAvailable}
      accountSettingsSections={accountSettingsSections}
      navigation={navigation}
      headerAccessory={headerAccessory}
      search={<HeaderSearch action={pathname as Route} directory={isDirectoryListing(pathname)} />}
      notificationAction={<NotificationBell className="c-topbar__icon" />}
      mobileMenuItems={mobileMenuItems}
      mobileMenuBadgeCount={notificationUnreadCount}
    >
      {children}
    </WorkshopShell>
  );
}
