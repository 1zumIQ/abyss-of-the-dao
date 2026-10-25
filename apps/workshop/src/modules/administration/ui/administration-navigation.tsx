'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/messages';


import { Check } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useMemo, type ReactNode } from 'react';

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
import { LandingPageIntro } from '@daoyuan/workshop-client/shell/LandingPageIntro';
import {
  NavigationLink,
} from '@daoyuan/workshop-client/shell/NavigationLink';
import {
  useEmbedMode,
  type EmbedMode,
} from '@daoyuan/workshop-client/shell/use-embed-mode';

export type AdministrationSection =
  | 'card-manifests'
  | 'cleanup'
  | 'packages'
  | 'notifications'
  | 'publishers';

export type ManagementNavigationSection = 'review' | AdministrationSection;

const workshopReviewPath = '/workshop/review' as Route;

type ManagementNavigationDestination = Readonly<{
  section: ManagementNavigationSection;
  label: string;
  href: Route;
}>;

/** Shared navigation source for administration and review. Desktop segments and mobile menus use the same destinations. */
function getManagementNavigationDestinations(locale: Locale = DEFAULT_LOCALE): readonly ManagementNavigationDestination[] {
  return [
  { section: 'review', label: translate(messages, locale, "managementNavigationDestinations.reviewDesk"), href: workshopReviewPath },
  { section: 'packages', label: translate(messages, locale, "managementNavigationDestinations.contentManagement"), href: packageGovernanceRoute() },
  { section: 'publishers', label: translate(messages, locale, "managementNavigationDestinations.publisherManagement"), href: publisherAdministrationListRoute() },
  { section: 'cleanup', label: translate(messages, locale, "managementNavigationDestinations.cleanupIssues"), href: cleanupAdministrationRoute() },
  { section: 'card-manifests', label: translate(messages, locale, "managementNavigationDestinations.cardManifests"), href: cardManifestAdministrationRoute() },
  { section: 'notifications', label: translate(messages, locale, "managementNavigationDestinations.notifications"), href: '/workshop/admin/notifications' as Route },
];
}

function opensAdministrationInNewWindow(
  href: Route,
  embedMode: EmbedMode,
): boolean {
  return embedMode === 'embed' && href.startsWith('/workshop/admin');
}

/** Register management destinations in the mobile top bar and mark the current section. Embedded Tavern administration links open in a new window, matching the main navigation. */
function useManagementNavigationMenu(
  section: ManagementNavigationSection | undefined,
): MobileShellMenuRegistration {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const router = useRouter();
  const embedMode = useEmbedMode();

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
function AdministrationTabs({
  section,
}: Readonly<{ section?: ManagementNavigationSection }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const embedMode = useEmbedMode();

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
              <NavigationLink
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
              </NavigationLink>
            );
          })}
      </div>
    </nav>
  );
}

/** Page frame shared by review and administration: one header, navigation and section rhythm. On mobile the top bar carries the title and destinations. */
export function ManagementPage({
  title,
  lead,
  section,
  busy = false,
  children,
}: Readonly<{
  title: string;
  lead: string;
  section?: ManagementNavigationSection;
  busy?: boolean;
  children?: ReactNode;
}>) {
  const mobileMenu = useManagementNavigationMenu(section);

  return (
    <div aria-busy={busy || undefined} className="l-container l-page">
      <LandingPageIntro
        title={title}
        description={lead}
        mobileHidden
        mobileMenu={mobileMenu}
        actions={<AdministrationTabs section={section} />}
      />
      {children}
    </div>
  );
}
