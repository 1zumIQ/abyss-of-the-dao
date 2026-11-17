'use client';

import { publicPathname } from '@daoyuan/i18n/routing';

import { useTranslations } from '@daoyuan/i18n/react';
import { chromeMessages } from './chrome-messages';
import { NotificationBell } from '@daoyuan/notifications/ui/notification-center';

import { BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@daoyuan/ui/breadcrumb';
import { Topbar, TopbarMenu } from '@daoyuan/ui/topbar';
import { ArrowLeft, ArrowUpRight, BookOpen, History, House, Menu, Search, Settings, Sparkles, Store, Trophy, Users } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useSidebarState } from '@daoyuan/ui/sidebar-state';
import type { Route } from 'next';
import Form from 'next/form';
import { usePathname } from 'next/navigation';
import { VERSION_LABELS, versionPath, DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import type { VersionKey } from '@daoyuan/content/versioning';
import { decodeCharacterRouteName } from '@daoyuan/content/character/routes';
import { ZONE_PATHS } from '@daoyuan/content/zones';
import { fortuneIndexPath } from '@/features/fortune/routes';
import { decodeLorePathSegment, loreIndexPath } from '@daoyuan/content/lore/routes';
import { Breadcrumb } from '@daoyuan/ui/breadcrumb';
import { ThemeToggle } from '@daoyuan/ui/theme';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { RankingsToggle } from '@/shared/shell/RankingsToggle';
import { WikiMainNavigationLink } from '@/shared/shell/WikiMainNavigationLink';
import { useAuth } from '@daoyuan/auth/wiki/client';
import { useUserPreferencesContext } from '@/features/preferences/UserPreferencesProvider';
import { VersionControl } from '@/features/gallery/components/VersionControl';
import { messages as galleryMessages } from '@/features/gallery/gallery-client-messages';
import { GALLERY_SEARCH_MODES, useGallerySearchModes } from '@/features/gallery/use-gallery-filters';
import { SearchModeSwitch } from '@daoyuan/ui/search-mode';

type WikiRouteSection = 'character' | 'lore' | 'fortune' | 'changelog' | 'rankings';

type WikiRouteHeaderProps = {
  children?: ReactNode;
} & (
  | { version: VersionKey; section: WikiRouteSection; breadcrumbs?: never }
  | {
    /**
     * The Lore pages, also outside builtin versions on the Workshop Lore
     * list: the main navigation then opens the reader's default version.
     */
    version?: VersionKey;
    section: 'lore';
    breadcrumbs?: never;
  }
  | {
    /**
     * A page outside builtin versions, a Workshop list or entry: the main
     * navigation opens the reader's default version and the page names its
     * own breadcrumbs.
     */
    version?: never;
    section: 'workshop';
    breadcrumbs: readonly BreadcrumbEntry[];
  }
);

type RankingsSearchMode = (typeof GALLERY_SEARCH_MODES)[number]['value'];

type BreadcrumbEntry = {
  label: string;
  href?: string;
};

export function WikiRouteHeader({ version: routeVersion, section, breadcrumbs: pageBreadcrumbs, children }: WikiRouteHeaderProps) {
  const t = useTranslations(chromeMessages);
  const { openSettings } = useAuth();
  const g = useTranslations(galleryMessages);
  const preferences = useUserPreferencesContext();
  const preferredVersion = preferences?.defaultVersion ?? DEFAULT_VERSION_KEY;
  // Rankings are a view of the gallery: they follow, and can change, the reader's gallery version.
  const isRankings = section === 'rankings';
  const version = (isRankings ? preferences?.defaultVersion : undefined) ?? routeVersion ?? preferredVersion;
  const searchModes = useGallerySearchModes();
  const [searchMode, setSearchMode] = useState<RankingsSearchMode>(GALLERY_SEARCH_MODES[0].value);
  const pathname = publicPathname(usePathname() ?? '');
  const [collapsed, setCollapsed] = useSidebarState(false);
  const hasSidebar = section === 'lore' || section === 'fortune';
  const galleryHref = versionPath(version);
  const breadcrumbs = section === 'workshop'
    ? pageBreadcrumbs ?? []
    : buildBreadcrumbs(version, section, pathname, t);
  const mainNavigationItems = [
    {
      icon: Users,
      section: 'character',
      label: t('characters'),
      href: galleryHref,
    },
    {
      icon: BookOpen,
      section: 'lore',
      label: t('lore'),
      href: loreIndexPath(version),
    },
    {
      icon: Sparkles,
      section: 'fortune',
      label: t('fortunes'),
      href: fortuneIndexPath(version),
    },
    {
      icon: Trophy,
      section: 'rankings',
      label: t('rankings'),
      href: '/applause/rankings',
    },
    {
      icon: History,
      section: 'changelog',
      label: t('changelog'),
      href: '/changelog',
    },
  ] as const satisfies readonly {
    icon: typeof Users;
    section: WikiRouteSection;
    label: string;
    href: string;
  }[];
  // The pressed trophy says where the rankings view is; the section menu stays the gallery's.
  const menuSection = isRankings ? 'character' : section;
  const menuItems = isRankings
    ? mainNavigationItems
      .filter((item) => item.section !== 'rankings')
      .map((item) => (item.section === 'character' ? { ...item, label: g('characterList') } : item))
    : mainNavigationItems;

  return (
    <div className={`c-wiki-route-shell${collapsed ? ' c-wiki-route-shell--sidebar-collapsed' : ''}`}>
    <header className={section === 'character' || section === 'workshop' ? 'c-header' : 'c-header c-header--catalog'}>

      <Topbar>
        {hasSidebar ? <button type="button" className="c-topbar__icon" aria-label={collapsed ? t('expandDirectory') : t('collapseDirectory')}
          aria-expanded={!collapsed} aria-controls={`${section}-directory`}
          onClick={() => setCollapsed((value) => !value)}><Menu aria-hidden="true" /></button> : null}
        {section === 'rankings' ? (
          // Rankings are a view of the gallery: Back takes the filter toggle's place and returns there.
          <WikiMainNavigationLink href={galleryHref} className="c-back-button"
            aria-label={t('returnToCharacters')} title={t('returnToCharacters')}>
            <ArrowLeft aria-hidden="true" />
          </WikiMainNavigationLink>
        ) : hasSidebar ? null : (
          // No back link and no sidebar to collapse: the leading slot holds Home, the character catalog.
          <WikiMainNavigationLink href={galleryHref} className="c-back-button c-topbar__home"
            aria-label={t('backToWikiHome')} title={t('backToWikiHome')}>
            <House aria-hidden="true" />
          </WikiMainNavigationLink>
        )}
        {/* The rankings view keeps the gallery's bar: its brand, version and search mode. */}
        <a href="/" className="c-topbar__brand">{t('daoyuan')}{isRankings ? null : ' '}<em>WIKI</em></a>
        <TopbarMenu label={menuItems.find((item) => item.section === menuSection)?.label ?? 'WIKI'}>
          <nav aria-label={t('wikiNavigation')}>
            {menuItems.map((item) => (
              <WikiMainNavigationLink key={item.section} href={item.href}
                aria-current={menuSection === item.section ? 'page' : undefined}>
                <item.icon aria-hidden="true" />{item.label}
              </WikiMainNavigationLink>
            ))}
          </nav>
        </TopbarMenu>
        {isRankings && preferences ? (
          <div className="c-gallery-topbar__version">
            <VersionControl version={version} onVersionChange={preferences.setDefaultVersion} />
          </div>
        ) : null}
        <Form action={versionPath(version) as Route} prefetch={false} className="c-topbar__search" role="search">
          {isRankings
            ? <SearchModeSwitch<RankingsSearchMode> value={searchMode} onValueChange={setSearchMode} options={searchModes} />
            : <Search aria-hidden="true" />}
          {isRankings && searchMode !== GALLERY_SEARCH_MODES[0].value
            ? <input type="hidden" name="searchMode" value={searchMode} />
            : null}
          {/* Pages without a directory sidebar name the search by its subject alone. */}
          <input type="search" name="q" aria-label={t('searchCharacters')}
            placeholder={hasSidebar ? t('searchPlaceholder') : t('searchCharacters')} />
        </Form>
        <div className="c-topbar__actions">
          <NotificationBell className="c-topbar__icon" />
          {section === 'rankings' ? <RankingsToggle href={galleryHref} current /> : null}
          <ThemeToggle />
          <button type="button" className="c-topbar__icon" aria-label={t('settings')} aria-haspopup="dialog" onClick={openSettings}>
            <Settings aria-hidden="true" />
          </button>
          <a href={ZONE_PATHS.workshop.basePath} className="c-topbar__exit" aria-label={g('daoyuanWorkshop')}><Store aria-hidden="true" /><span>{t('workshop')}</span><ArrowUpRight aria-hidden="true" /></a>
        </div>
      </Topbar>
      {!hasSidebar && section !== 'changelog' && section !== 'rankings' ? <div className="c-header__row c-header__row--breadcrumbs">
        <div className="c-header__container">
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink className="cursor-default hover:text-muted-foreground">WIKI</BreadcrumbLink>
              </BreadcrumbItem>
              {breadcrumbs.map((item) => (
                <BreadcrumbSegment key={`${item.href ?? 'current'}-${item.label}`} item={item} />
              ))}
            </BreadcrumbList>
          </Breadcrumb>
        </div>
      </div> : null}
    </header>
    {children}
    </div>
  );
}

function BreadcrumbSegment({ item }: { item: BreadcrumbEntry }) {
  return (
    <>
      <BreadcrumbSeparator />
      <BreadcrumbItem>
        {item.href ? (
          <BreadcrumbLink asChild>
            <IntentPrefetchLink href={item.href as Route} prefetchMode="full">{item.label}</IntentPrefetchLink>
          </BreadcrumbLink>
        ) : (
          <BreadcrumbPage>{item.label}</BreadcrumbPage>
        )}
      </BreadcrumbItem>
    </>
  );
}

function buildBreadcrumbs(version: VersionKey, section: WikiRouteSection, pathname: string, t: ReturnType<typeof useTranslations<keyof typeof chromeMessages.en>>): BreadcrumbEntry[] {
  if (section === 'changelog' || section === 'rankings') {
    return [{ label: t(section) }];
  }

  if (section === 'character') {
    const name = currentCharacterName(pathname);
    return [
      { label: t('characters'), href: versionPath(version) },
      { label: name || VERSION_LABELS[version] },
    ];
  }

  if (section === 'fortune') {
    return [{ label: t('fortunes') }];
  }

  const loreRoute = currentLoreRoute(pathname);
  if (!loreRoute.category) {
    return [{ label: t('lore') }];
  }

  const categoryHref = `/${version}/lore/${encodeURIComponent(loreRoute.category)}`;
  if (!loreRoute.entryTitle) {
    return [
      { label: t('lore'), href: loreIndexPath(version) },
      { label: loreRoute.category },
    ];
  }

  return [
    { label: t('lore'), href: loreIndexPath(version) },
    { label: loreRoute.category, href: categoryHref },
    { label: loreRoute.entryTitle },
  ];
}

function currentCharacterName(pathname: string): string {
  const segments = pathname.split('/').filter(Boolean);
  const rawName = segments[1] === 'characters' ? segments[2] : '';
  return rawName ? decodeCharacterRouteName(rawName) : '';
}

function currentLoreRoute(pathname: string): { category?: string; entryTitle?: string } {
  const segments = pathname.split('/').filter(Boolean);
  if (segments[1] !== 'lore') return {};

  const rawCategory = segments[2];
  if (!rawCategory) return {};

  const category = decodeLorePathSegment(rawCategory);
  const rawEntry = segments[3];
  if (!rawEntry) return { category };

  const entrySlug = decodeLorePathSegment(rawEntry);
  const separatorIndex = entrySlug.indexOf('-');
  const entryTitle = separatorIndex > 0 ? entrySlug.slice(separatorIndex + 1) : entrySlug;
  return { category, entryTitle };
}
