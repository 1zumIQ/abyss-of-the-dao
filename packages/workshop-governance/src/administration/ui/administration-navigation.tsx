'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import {
  ArrowUpRight,
  Bell,
  Check,
  Hammer,
  Package,
  ScrollText,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useMemo, type ReactNode } from 'react';

import './administration-navigation.css';
import { AdministrationCrumbs, type AdministrationCrumb } from './administration-detail';

import {
  MobileShellChrome,
  type MobileShellMenuRegistration,
  type MobileShellMenuItem,
  type MobileShellSearchRegistration,
} from '@daoyuan/ui/mobile-shell';

import {
  cardManifestAdministrationRoute,
  cleanupAdministrationRoute,
  packageGovernanceRoute,
  publisherAdministrationListRoute,
} from '@daoyuan/workshop-governance/administration/routes';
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
  icon: LucideIcon;
}>;

type ManagementNavigationGroup = Readonly<{
  key: 'moderation' | 'content' | 'accounts' | 'operations';
  label: string;
  destinations: readonly ManagementNavigationDestination[];
}>;

/** Shared navigation source for administration and review, grouped by job. The desktop rail and the mobile menu use the same groups. */
function getManagementNavigationGroups(locale: Locale = DEFAULT_LOCALE): readonly ManagementNavigationGroup[] {
  const copy = (key: keyof typeof messages.en) => translate(messages, locale, key);
  return [
    { key: 'moderation', label: copy("managementNavigationGroups.moderation"), destinations: [
      { section: 'review', label: copy("managementNavigationDestinations.reviewDesk"), href: workshopReviewPath, icon: ShieldCheck },
    ] },
    { key: 'content', label: copy("managementNavigationGroups.content"), destinations: [
      { section: 'packages', label: copy("managementNavigationDestinations.works"), href: packageGovernanceRoute(), icon: Package },
      { section: 'card-manifests', label: copy("managementNavigationDestinations.cardManifests"), href: cardManifestAdministrationRoute(), icon: ScrollText },
    ] },
    { key: 'accounts', label: copy("managementNavigationGroups.accounts"), destinations: [
      { section: 'publishers', label: copy("managementNavigationDestinations.publishers"), href: publisherAdministrationListRoute(), icon: Users },
    ] },
    { key: 'operations', label: copy("managementNavigationGroups.operations"), destinations: [
      { section: 'cleanup', label: copy("managementNavigationDestinations.cleanupIssues"), href: cleanupAdministrationRoute(), icon: Hammer },
      { section: 'notifications', label: copy("managementNavigationDestinations.notifications"), href: '/workshop/admin/notifications' as Route, icon: Bell },
    ] },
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
    () => getManagementNavigationGroups(locale).flatMap((group): MobileShellMenuItem[] => [
      { kind: 'label', key: group.key, label: group.label },
      ...group.destinations.map((destination): MobileShellMenuItem => ({
        kind: 'action',
        key: destination.section,
        label: destination.label,
        icon: destination.icon,
        trailing: section === destination.section ? <Check aria-hidden="true" /> : undefined,
        onSelect: () => {
          if (opensAdministrationInNewWindow(destination.href, embedMode)) {
            window.open(destination.href, '_blank', 'noopener,noreferrer');
          } else {
            router.push(destination.href);
          }
        },
      })),
    ]),
    [embedMode, router, section, locale],
  );

  return { label: translateCopy("usemanagementnavigationmenu.administrationNavigationAndSettings"), items };
}

/** Desktop rail: destinations grouped by job; the current one carries aria-current. */
function AdministrationNavigation({
  section,
}: Readonly<{ section?: ManagementNavigationSection }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const embedMode = useEmbedMode();

  return (
    <nav aria-label={translateCopy("administrationtabs.administrationNavigation")} className="c-admin-nav">
      {getManagementNavigationGroups(locale).map((group) => (
        <div key={group.key} className="c-admin-nav__group" role="group" aria-labelledby={`admin-nav-${group.key}`}>
          <p className="c-admin-nav__label" id={`admin-nav-${group.key}`}>{group.label}</p>
          {group.destinations.map((destination) => {
            const openInNewWindow = opensAdministrationInNewWindow(destination.href, embedMode);
            const Icon = destination.icon;
            return (
              <NavigationLink
                key={destination.section}
                aria-current={section === destination.section ? 'page' : undefined}
                className="c-admin-nav__item"
                href={destination.href}
                {...(openInNewWindow
                  ? { target: '_blank', rel: 'noopener noreferrer' }
                  : {})}
              >
                <Icon aria-hidden="true" />
                <span>{destination.label}</span>
                {openInNewWindow ? <>
                  <ArrowUpRight aria-hidden="true" className="c-admin-nav__external" />
                  <span className="sr-only">{translateCopy("administrationtabs.opensInANewWindow")}</span>
                </> : null}
              </NavigationLink>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** Page frame shared by review and administration: the rail beside one header and section rhythm. On mobile the top bar carries the title, the destinations and the page's search. */
export function ManagementPage({
  title,
  lead,
  section,
  search,
  busy = false,
  entityHead = false,
  actions,
  crumbs,
  children,
}: Readonly<{
  title: string;
  lead: string;
  section?: ManagementNavigationSection;
  /** The list's search; phones show it in the top bar instead of the toolbar. */
  search?: MobileShellSearchRegistration;
  busy?: boolean;
  /**
   * The children open with the entity's own head and its heading, so the page head is left out
   * and only the phone top bar carries the title.
   */
  entityHead?: boolean;
  /** The page's own actions, at the end of the page head (a primary action, a version picker). */
  actions?: ReactNode;
  /** The lists above this page, outermost first, shown over the title. */
  crumbs?: readonly AdministrationCrumb[];
  children?: ReactNode;
}>) {
  const mobileMenu = useManagementNavigationMenu(section);

  return (
    <div className="c-admin-layout">
      <div className="c-admin-layout__nav">
        <AdministrationNavigation section={section} />
      </div>
      <div aria-busy={busy || undefined} className="c-admin-layout__main l-page">
        {entityHead ? (
          <MobileShellChrome menu={mobileMenu} search={search} title={title} />
        ) : (
          <>
            {crumbs && crumbs.length > 0 ? (
              <div className="c-admin-layout__crumbs">
                <AdministrationCrumbs crumbs={crumbs} current={title} />
              </div>
            ) : null}
            <LandingPageIntro
              actions={actions}
              title={title}
              description={lead}
              mobileHidden
              mobileMenu={mobileMenu}
              mobileSearch={search}
            />
          </>
        )}
        {children}
      </div>
    </div>
  );
}
