'use client';
import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';

import {
  NotificationBell,
  useNotificationMenuItem,
  useNotificationUnreadCount,
} from '@daoyuan/notifications/ui/notification-center';
import { useTavernMigrationSettingsSection } from '@daoyuan/previewer/workshop/maintenance/useTavernMigrationSettingsSection';
import { useOptionalWorkshopConsumerRegistry } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { decodeRegistrySnapshotDescriptorCanonicalBytesV1, verifyRegistryIndexBytesAgainstDescriptorV1, selectedRegistryCardManifest } from '@daoyuan/domain/registry/snapshot';
import { registeredCardByName } from '@daoyuan/content/versioning/cards';
import { HeaderSearch } from '@daoyuan/registry/ui/client/directory/HeaderSearch';
import { WorkshopShell } from '@daoyuan/workshop-client/shell/WorkshopShell';
import type { Route } from 'next';
import { useMemo, type ReactNode } from 'react';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  isDirectoryListing,
  useWorkshopSiteNavigation,
  useWorkshopSitePathname,
} from './site-navigation';

function readCurrentCardManifestFromRegistry(
  registry: ReturnType<typeof useOptionalWorkshopConsumerRegistry>,
  cardName: string,
): Effect.Effect<unknown, unknown> {
  return Effect.gen(function* () {
    if (registry === null) return yield* Effect.fail(new Error('Pinned Registry is unavailable'));
    const version = registeredCardByName(cardName)?.coreVersion;
    if (version === undefined) return yield* Effect.fail(new Error('Current card is not a registered CardManifest'));
    const pinned = yield* Effect.tryPromise({
      try: () => registry.copyPinnedBytesForPreview(),
      catch: (error) => error,
    });
    const descriptor = yield* Effect.tryPromise({
      try: () => decodeRegistrySnapshotDescriptorCanonicalBytesV1(pinned.descriptorBytes),
      catch: (error) => error,
    });
    const index = yield* Effect.tryPromise({
      try: () => verifyRegistryIndexBytesAgainstDescriptorV1(descriptor.wire, pinned.indexBytes),
      catch: (error) => error,
    });
    const manifest = selectedRegistryCardManifest(index.current, version);
    if (manifest === undefined) return yield* Effect.fail(new Error('Current CardManifest is absent from the pinned Registry Index'));
    return manifest;
  });
}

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
    (cardName: string) => runPromise(readCurrentCardManifestFromRegistry(registry, cardName))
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
