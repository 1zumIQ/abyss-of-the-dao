'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/messages';


import { Check } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';

import type {
  MobileShellMenuRegistration,
  MobileShellMenuItem,
} from '@daoyuan/ui/mobile-shell';

import {
  cardManifestAdministrationRoute,
  cleanupAdministrationRoute,
  packageGovernanceRoute,
  publisherAdministrationListRoute,
} from '@/modules/administration/routes';
import {
  WorkshopNavigationLink,
} from '@/modules/shell/ui/WorkshopNavigationLink';
import {
  useWorkshopEmbedMode,
  type WorkshopEmbedMode,
} from '@/modules/shell/ui/useWorkshopEmbedMode';

export type AdministrationSection =
  | 'card-manifests'
  | 'cleanup'
  | 'packages'
  | 'notifications'
  | 'publishers';

export type ManagementNavigationSection = 'review' | AdministrationSection;

export const workshopReviewPath = '/workshop/review' as Route;

export type ManagementNavigationDestination = Readonly<{
  section: ManagementNavigationSection;
  label: string;
  href: Route;
}>;

/** Shared navigation source for administration and review. Desktop segments and mobile menus use the same destinations. */
export function getManagementNavigationDestinations(locale: Locale = DEFAULT_LOCALE): readonly ManagementNavigationDestination[] {
  return [
  { section: 'review', label: translate(messages, locale, "managementNavigationDestinations.reviewDesk"), href: workshopReviewPath },
  { section: 'packages', label: translate(messages, locale, "managementNavigationDestinations.contentManagement"), href: packageGovernanceRoute() },
  { section: 'publishers', label: translate(messages, locale, "managementNavigationDestinations.publisherManagement"), href: publisherAdministrationListRoute() },
  { section: 'cleanup', label: translate(messages, locale, "managementNavigationDestinations.cleanupIssues"), href: cleanupAdministrationRoute() },
  { section: 'card-manifests', label: translate(messages, locale, "managementNavigationDestinations.cardManifests"), href: cardManifestAdministrationRoute() },
  { section: 'notifications', label: translate(messages, locale, "managementNavigationDestinations.notifications"), href: '/workshop/admin/notifications' as Route },
];
}

export const MANAGEMENT_NAVIGATION_DESTINATIONS = getManagementNavigationDestinations();

function opensAdministrationInNewWindow(
  href: Route,
  embedMode: WorkshopEmbedMode,
): boolean {
  return embedMode === 'embed' && href.startsWith('/workshop/admin');
}

/** Register management destinations in the mobile top bar and mark the current section. Embedded Tavern administration links open in a new window, matching the main navigation. */
export function useManagementNavigationMenu(
  section: ManagementNavigationSection | undefined,
): MobileShellMenuRegistration {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const router = useRouter();
  const embedMode = useWorkshopEmbedMode();

  const items = useMemo<readonly MobileShellMenuItem[]>(
    () => getManagementNavigationDestinations(locale).map((destination) => ({
      kind: 'action',
      key: destination.section,
      label: destination.label,
      trailing: section === destination.section ? <Check aria-hidden="true" /> : undefined,
      onSelect: () => {
        if (opensAdministrationInNewWindow(destination.href, embedMode)) {
          window.open(destination.href, '_blank', 'noopener,noreferrer');
        } else {
          router.push(destination.href);
        }
      },
    })),
    [embedMode, router, section, locale],
  );

  return { label: translateCopy("usemanagementnavigationmenu.administrationNavigationAndSettings"), items };
}

/** Desktop management navigation marks the current destination with aria-current. */
export function AdministrationTabs({
  section,
}: Readonly<{ section?: ManagementNavigationSection }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const embedMode = useWorkshopEmbedMode();

  return (
    <nav aria-label={translateCopy("administrationtabs.administrationNavigation")} className="c-admin-tabs">
      <div className="c-segmented" role="group">
        {getManagementNavigationDestinations(locale)
          .map((destination) => {
            const openInNewWindow = opensAdministrationInNewWindow(
              destination.href,
              embedMode,
            );
            return (
              <WorkshopNavigationLink
                key={destination.section}
                aria-current={section === destination.section ? 'page' : undefined}
                className="c-segmented__item"
                href={destination.href}
                {...(openInNewWindow
                  ? { target: '_blank', rel: 'noopener noreferrer' }
                  : {})}
              >
                {destination.label}
                {openInNewWindow ? (
                  <span className="sr-only">{translateCopy("administrationtabs.opensInANewWindow")}</span>
                ) : null}
              </WorkshopNavigationLink>
            );
          })}
      </div>
    </nav>
  );
}
