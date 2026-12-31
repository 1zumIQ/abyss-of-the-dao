'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './navigation-messages';
import { messages as sharedMessages } from './shared-messages';


import {
  ArrowLeft,
  ArrowUpRight,
  Bell,
  BookOpen,
  Check,
  Hammer,
  Package,
  ScrollText,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { Route } from 'next';
import { usePageRouter } from '@daoyuan/ui/page-link';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import './administration-navigation.css';
import { AdministrationCrumbs, type AdministrationCrumb } from './administration-detail';

import {
  MobileShellChrome,
  MobileShellTopBarBack,
  type MobileShellMenuRegistration,
  type MobileShellMenuItem,
  type MobileShellSearchRegistration,
} from '@daoyuan/ui/mobile-shell';

import {
  canReviewersOpenWorkshopAdministrationDestination,
  WORKSHOP_ADMINISTRATION_NAVIGATION_COUNT_LIMIT,
  type WorkshopAdministrationDestination,
  type WorkshopAdministrationNavigationViewV1,
} from '@daoyuan/workshop-administration/domain';
import {
  cardManifestAdministrationRoute,
  cleanupAdministrationRoute,
  packageGovernanceRoute,
  publisherAdministrationListRoute,
  wikiAdministrationRoute,
} from '@daoyuan/workshop-administration/routes';
import { LandingPageIntro } from '@daoyuan/workshop-client/shell/LandingPageIntro';
import {
  NavigationLink,
} from '@daoyuan/workshop-client/shell/NavigationLink';
import { ReturnLink } from '@daoyuan/workshop-client/shell/ReturnLink';
import {
  useEmbedMode,
  type EmbedMode,
} from '@daoyuan/workshop-client/shell/use-embed-mode';

export type ManagementNavigationSection = WorkshopAdministrationDestination;

export type AdministrationSection = Exclude<ManagementNavigationSection, 'review'>;

const workshopReviewPath = '/workshop/review' as Route;

type ManagementNavigationDestination = Readonly<{
  section: ManagementNavigationSection;
  label: string;
  href: Route;
  icon: LucideIcon;
  /** The queue count the rail shows beside it, once the navigation read has one above zero. */
  count?: ManagementNavigationCount;
}>;

type ManagementNavigationCount = Readonly<{
  /** The number shown, "99+" past the read's limit. */
  shown: string;
  /** The count in words, for assistive technology. */
  label: string;
}>;

const ManagementNavigationAccessContext = createContext<
  WorkshopAdministrationNavigationViewV1 | undefined
>(undefined);

/** Hands the frame the destinations confirmed for the current viewer. */
export function ManagementNavigationAccessProvider({
  children,
  value,
}: Readonly<{ children: ReactNode; value: WorkshopAdministrationNavigationViewV1 | undefined }>) {
  return (
    <ManagementNavigationAccessContext.Provider value={value}>
      {children}
    </ManagementNavigationAccessContext.Provider>
  );
}

/** The viewer's navigation read, or undefined while it is unknown. */
export function useManagementNavigationAccess(): WorkshopAdministrationNavigationViewV1 | undefined {
  return useContext(ManagementNavigationAccessContext);
}

type ManagementNavigationGroup = Readonly<{
  key: 'moderation' | 'content' | 'accounts' | 'operations';
  label: string;
  destinations: readonly ManagementNavigationDestination[];
}>;

/** The section of the page being shown, for the states inside it that name the page. */
const ManagementSectionContext = createContext<ManagementNavigationSection | undefined>(undefined);

/**
 * The destination the current page belongs to, by its rail label, and who it is for. A refusal
 * names it ("Publishers is for administrators"); undefined outside a sectioned page.
 */
export function useManagementPageDestination(): Readonly<{
  label: string;
  audience: 'administrators' | 'reviewers';
}> | undefined {
  const { locale } = useLocale();
  const section = useContext(ManagementSectionContext);
  return useMemo(() => {
    if (section === undefined) return undefined;
    const destination = getManagementNavigationGroups(locale)
      .flatMap((group) => group.destinations)
      .find((candidate) => candidate.section === section);
    return destination && {
      label: destination.label,
      audience: canReviewersOpenWorkshopAdministrationDestination(section) ? 'reviewers' : 'administrators',
    };
  }, [locale, section]);
}

/** Shared navigation source for administration and review, grouped by job. The desktop rail and the mobile menu use the same groups. */
function getManagementNavigationGroups(locale: Locale = DEFAULT_LOCALE): readonly ManagementNavigationGroup[] {
  const copy = (key: keyof typeof messages.en) => translate(messages, locale, key);
  return [
    { key: 'moderation', label: copy("managementNavigationGroups.moderation"), destinations: [
      { section: 'review', label: copy("managementNavigationDestinations.reviewDesk"), href: workshopReviewPath, icon: ShieldCheck },
    ] },
    { key: 'content', label: copy("managementNavigationGroups.content"), destinations: [
      { section: 'packages', label: copy("managementNavigationDestinations.works"), href: packageGovernanceRoute(), icon: Package },
      { section: 'wiki', label: copy("managementNavigationDestinations.wiki"), href: wikiAdministrationRoute(), icon: BookOpen },
      { section: 'card-manifests', label: copy("managementNavigationDestinations.cardManifests"), href: cardManifestAdministrationRoute(), icon: ScrollText },
    ] },
    { key: 'accounts', label: copy("managementNavigationGroups.accounts"), destinations: [
      { section: 'publishers', label: translate(sharedMessages, locale, "managementNavigationDestinations.publishers"), href: publisherAdministrationListRoute(), icon: Users },
    ] },
    { key: 'operations', label: copy("managementNavigationGroups.operations"), destinations: [
      { section: 'cleanup', label: copy("managementNavigationDestinations.cleanupIssues"), href: cleanupAdministrationRoute(), icon: Hammer },
      { section: 'notifications', label: copy("managementNavigationDestinations.notifications"), href: '/workshop/admin/notifications' as Route, icon: Bell },
    ] },
  ];
}

/** A queue count as shown: reads stop at the navigation limit, so a count there reads "99+". */
export function shownManagementCount(count: number, locale: Locale): string {
  return count >= WORKSHOP_ADMINISTRATION_NAVIGATION_COUNT_LIMIT
    ? translate(messages, locale, "managementNavigationCounts.overflow")
    : String(count);
}

function navigationCount(
  count: number | null,
  words: (shown: string) => string,
  locale: Locale,
): ManagementNavigationCount | undefined {
  if (count === null || count === 0) return undefined;
  const shown = shownManagementCount(count, locale);
  return { shown, label: words(shown) };
}

/**
 * The groups the viewer may open: a destination their account cannot open is left out, a group
 * left empty goes with it, and the queues carry their counts.
 */
function useManagementNavigationGroups(): readonly ManagementNavigationGroup[] {
  const { locale } = useLocale();
  const navigation = useManagementNavigationAccess();
  return useMemo(() => {
    if (!navigation || navigation.destinations.length === 0) return [];
    const groups = getManagementNavigationGroups(locale);
    const open = new Set(navigation.destinations);
    const counts: Partial<Record<ManagementNavigationSection, ManagementNavigationCount>> = {
      review: navigationCount(
        navigation.counts.pendingReviews,
        (count) => translate(messages, locale, "managementNavigationCounts.waiting", { count }),
        locale,
      ),
      wiki: navigationCount(
        navigation.counts.failedWikiRuns,
        (count) => translate(messages, locale, navigation.counts.failedWikiRuns === 1 ? "managementNavigationCounts.failedRunsOne" : "managementNavigationCounts.failedRuns", { count }),
        locale,
      ),
      cleanup: navigationCount(
        navigation.counts.stalledCleanup,
        (count) => translate(messages, locale, "managementNavigationCounts.stalled", { count }),
        locale,
      ),
    };
    return groups.map((group) => ({
      ...group,
      destinations: group.destinations
        .filter((destination) => open.has(destination.section))
        .map((destination) => {
          const count = counts[destination.section];
          return count ? { ...destination, count } : destination;
        }),
    })).filter((group) => group.destinations.length > 0);
  }, [locale, navigation]);
}

function NavigationCount({ count }: Readonly<{ count: ManagementNavigationCount }>) {
  return (
    <span className="c-admin-nav__count" data-tone="attention">
      <span aria-hidden="true">{count.shown}</span>
      <span className="sr-only">{count.label}</span>
    </span>
  );
}

function opensAdministrationInNewWindow(
  href: Route,
  embedMode: EmbedMode,
): boolean {
  return embedMode === 'embed' && href.startsWith('/workshop/admin');
}

/** One choice in the phone menu, without an icon; the current one reads gold, with its check. */
export function managementMenuChoice({
  key,
  label,
  ariaLabel,
  current,
  trailing,
  onSelect,
}: Readonly<{
  key: string;
  label: string;
  ariaLabel?: string;
  current: boolean;
  /** What the choice carries at its end, such as a count, before the check. */
  trailing?: ReactNode;
  onSelect: () => void;
}>): MobileShellMenuItem {
  return {
    kind: 'action',
    key,
    label: current ? <span className="c-admin-nav__menu-current">{label}</span> : label,
    ariaLabel,
    trailing: trailing || current ? <>
      {trailing}
      {current ? <Check aria-hidden="true" /> : null}
    </> : undefined,
    onSelect,
  };
}

/** Register the page's own rows, then the management destinations, in the mobile top bar and mark the current section. Embedded Tavern administration links open in a new window, matching the main navigation. */
function useManagementNavigationMenu(
  section: ManagementNavigationSection | undefined,
  pageItems: readonly MobileShellMenuItem[] | undefined,
): MobileShellMenuRegistration {
  const translateCopy = useTranslations(messages);
  const router = usePageRouter();
  const embedMode = useEmbedMode();
  const groups = useManagementNavigationGroups();

  const items = useMemo<readonly MobileShellMenuItem[]>(
    () => groups.flatMap((group): MobileShellMenuItem[] => [
      { kind: 'label', key: group.key, label: group.label },
      ...group.destinations.map((destination) => managementMenuChoice({
        key: destination.section,
        label: destination.label,
        current: section === destination.section,
        ariaLabel: destination.count ? `${destination.label} ${destination.count.label}` : undefined,
        trailing: destination.count ? <NavigationCount count={destination.count} /> : undefined,
        onSelect: () => {
          if (opensAdministrationInNewWindow(destination.href, embedMode)) {
            window.open(destination.href, '_blank', 'noopener,noreferrer');
          } else {
            router.push(destination.href);
          }
        },
      })),
    ]),
    [embedMode, groups, router, section],
  );

  const label = translateCopy("usemanagementnavigationmenu.administrationNavigationAndSettings");
  // The ⋯ button takes the menu's own name, as the boards give it.
  return {
    label,
    triggerLabel: () => label,
    items: pageItems && pageItems.length > 0
      ? [...pageItems, ...(items.length > 0 ? [{ kind: 'separator', key: 'page' } as const] : []), ...items]
      : items,
    variant: 'administration',
  };
}

/** Desktop rail: destinations grouped by job; the current one carries aria-current. */
function AdministrationNavigation({
  section,
}: Readonly<{ section?: ManagementNavigationSection }>) {
  const translateCopy = useTranslations(messages);
  const embedMode = useEmbedMode();
  const groups = useManagementNavigationGroups();

  return (
    <nav aria-label={translateCopy("administrationtabs.administrationNavigation")} className="c-admin-nav">
      {groups.map((group) => (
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
                {/* The space keeps the count a word of its own in the link's name. A page that opens
                    in a new window shows only that mark; its queue is counted where it opens. */}
                {destination.count && !openInNewWindow ? <> <NavigationCount count={destination.count} /></> : null}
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

/**
 * What an entity head puts in the phone top bar in place of the management destinations: a way
 * back to its list in the lead, and its own ⋯ menu of the head's actions.
 */
export type ManagementEntityChromeRegistration = Readonly<{
  back: Readonly<{ href: Route; label: string }>;
  menu: MobileShellMenuRegistration;
}>;

const ManagementEntityChromeContext = createContext<
  ((chrome: ManagementEntityChromeRegistration | undefined) => void) | undefined
>(undefined);

/**
 * Hands the page frame an entity head's phone top bar while the head is shown. Pass a memoized
 * menu; the frame keeps the destinations menu until a head registers one.
 */
export function ManagementEntityChrome({
  back,
  menu,
}: ManagementEntityChromeRegistration) {
  const register = useContext(ManagementEntityChromeContext);
  const { href, label } = back;
  useEffect(() => {
    if (!register) return undefined;
    register({ back: { href, label }, menu });
    return () => register(undefined);
  }, [href, label, menu, register]);
  return null;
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
  menuItems,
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
   * and only the phone top bar carries the title. The head may give that bar a back link and its
   * own menu through ManagementEntityChrome.
   */
  entityHead?: boolean;
  /** The page's own actions, at the end of the page head (a primary action, a version picker). */
  actions?: ReactNode;
  /** The lists above this page, outermost first, shown over the title. */
  crumbs?: readonly AdministrationCrumb[];
  /** The page's own rows, which lead the phone menu above the destinations. */
  menuItems?: readonly MobileShellMenuItem[];
  children?: ReactNode;
}>) {
  const mobileMenu = useManagementNavigationMenu(section, menuItems);
  const [entityChrome, setEntityChrome] = useState<ManagementEntityChromeRegistration>();

  return (
    <div className="c-admin-layout">
      <div className="c-admin-layout__nav">
        <AdministrationNavigation section={section} />
      </div>
      <div
        aria-busy={busy || undefined}
        className="c-admin-layout__main l-page"
        data-head={entityHead ? 'entity' : 'page'}
      >
        {entityHead ? (
          <>
            <MobileShellChrome menu={entityChrome?.menu ?? mobileMenu} search={search} title={title} />
            {entityChrome ? (
              <MobileShellTopBarBack>
                <ReturnLink
                  aria-label={entityChrome.back.label}
                  className="c-back-button"
                  href={entityChrome.back.href}
                >
                  <ArrowLeft aria-hidden="true" />
                </ReturnLink>
              </MobileShellTopBarBack>
            ) : null}
          </>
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
        <ManagementSectionContext.Provider value={section}>
          <ManagementEntityChromeContext.Provider value={setEntityChrome}>
            {children}
          </ManagementEntityChromeContext.Provider>
        </ManagementSectionContext.Provider>
      </div>
    </div>
  );
}
