'use client';
import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';

import {
  NotificationBell,
  useNotificationMenuItem,
  useNotificationUnreadCount,
} from '@daoyuan/notifications/ui/notification-center';
import { useTavernMigrationSettingsSection } from '@daoyuan/previewer/workshop/maintenance/useTavernMigrationSettingsSection';
import { useOptionalWorkshopConsumerRegistry } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { registeredCardByName } from '@daoyuan/content/versioning/cards';
import { HeaderSearch } from '@daoyuan/registry/ui/client/directory/HeaderSearch';
import { WorkshopShell } from '@daoyuan/workshop-client/shell/WorkshopShell';
import type { Route } from 'next';
import { useMemo, type ReactNode } from 'react';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';

import {
  isDirectoryListing,
  useWorkshopSiteNavigation,
  useWorkshopSitePathname,
} from './site-navigation';

/**
 * Only the lazily loaded Migration section reads the current CardManifest, so
 * its Registry snapshot decoder loads with it, never with the site shell.
 */
const readCurrentCardManifestFromRegistry = Effect.fn('workshop.site-shell.read-current-card-manifest')(function* (
  registry: ReturnType<typeof useOptionalWorkshopConsumerRegistry>,
  cardName: string,
) {
  if (registry === null) return yield* Effect.fail(new Error('Pinned Registry is unavailable'));
  const version = registeredCardByName(cardName)?.coreVersion;
  if (version === undefined) return yield* Effect.fail(new Error('Current card is not a registered CardManifest'));
  const { readSelectedWorkshopCardManifest } = yield* Effect.tryPromise({
    try: () => import('@daoyuan/registry/client/selected-card-manifest'),
    catch: (error) => error,
  });
  return yield* readSelectedWorkshopCardManifest(registry, version);
});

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
  const registry = useOptionalWorkshopConsumerRegistry();
  const readCurrentCardManifest = useMemo(() => (
    (cardName: string): Promise<unknown> => runPromise(readCurrentCardManifestFromRegistry(registry, cardName))
  ), [registry]);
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
