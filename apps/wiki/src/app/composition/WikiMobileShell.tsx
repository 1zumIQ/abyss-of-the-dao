'use client';

import { publicPathname } from '@daoyuan/i18n/routing';

import { useTranslations } from '@daoyuan/i18n/react';
import { chromeMessages } from './chrome-messages';
import { useNotificationMenuItem, useNotificationUnreadCount } from '@daoyuan/notifications/ui/notification-center';

import { BookOpen, History, Settings, Sparkles, Store, Users } from 'lucide-react';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import { useMemo, type ReactNode } from 'react';

import { loreIndexPath } from '@daoyuan/content/lore/routes';
import { normalizeVersionKey, versionPath } from '@daoyuan/content/versioning';
import type { VersionKey } from '@daoyuan/content/versioning';
import { workshopListPath, workshopRouteKindOfPath } from '@daoyuan/content/wiki-dataset/routes';
import { ZONE_PATHS } from '@daoyuan/content/zones';
import {
  MobileShell,
  type MobileShellLinkComponentProps,
  type MobileShellMenuItem,
  type MobileShellTab,
  useMobileShellThemeMenuItem,
} from '@daoyuan/ui/mobile-shell';

import { useAuth } from '@daoyuan/auth/wiki/client';
import { useRouteModalStatus, type RouteModalStatus } from '@/features/modal/navigation/RouteModalCoordinator';
import { parseModalRoutePath } from '@/features/modal/navigation/route-path';
import { fortuneIndexPath } from '@/features/fortune/routes';
import { useUserPreferences } from '@/features/preferences/UserPreferencesProvider';
import { WikiMainNavigationLink } from '@/shared/shell/WikiMainNavigationLink';

const selectRouteModalBackgroundPath = (status: RouteModalStatus) => status.routeModalBackgroundPath;

function WikiMobileShellLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <WikiMainNavigationLink href={href as Route} {...props} />;
}

type WikiMobileSection = 'character' | 'lore' | 'fortune' | 'changelog';


function resolveWikiMobileSection(pathname: string): WikiMobileSection | undefined {
  const segments = pathname.split('/').filter(Boolean);
  const [first, second] = segments;

  if (first === 'changelog') return 'changelog';
  // Rankings share the character section chrome.
  if (first === 'applause') return 'character';
  // Workshop lists and entries are the character and Lore sections of no version.
  const workshopKind = workshopRouteKindOfPath(pathname);
  if (workshopKind !== null) return workshopKind;
  if (first !== undefined && !normalizeVersionKey(first)) return undefined;
  if (second === 'lore') return 'lore';
  if (second === 'fortunes') return 'fortune';
  return 'character';
}

export function WikiMobileShell({ children }: { children?: ReactNode }) {
  const t = useTranslations(chromeMessages);
  const pathname = publicPathname(usePathname() ?? '');
  const { defaultVersion } = useUserPreferences();
  const { openSettings } = useAuth();
  const themeMenuItem = useMobileShellThemeMenuItem();
  const notificationMenuItem = useNotificationMenuItem();
  const notificationUnreadCount = useNotificationUnreadCount();

  const routeModalBackgroundPath = useRouteModalStatus(selectRouteModalBackgroundPath);

  // The chrome names the page: under a route modal that is the page the modal
  // was opened over, not the modal's target, which the URL names meanwhile. A
  // modal restored from history has only its URL, so its target's section.
  const wikiPathname = routeModalBackgroundPath !== null
    ? publicPathname(parseModalRoutePath(routeModalBackgroundPath).pathname)
    : pathname.startsWith('/modal/')
      ? pathname.slice('/modal'.length)
      : pathname;
  const section = resolveWikiMobileSection(wikiPathname);
  // Rankings keep the character section's chrome, but no tab claims them.
  const onRankings = wikiPathname.split('/').filter(Boolean)[0] === 'applause';
  // Inside the Workshop source, the character and Lore tabs stay in it.
  const inWorkshop = workshopRouteKindOfPath(wikiPathname) !== null;
  const version: VersionKey = useMemo(() => {
    const firstSegment = wikiPathname.split('/').filter(Boolean)[0];
    return normalizeVersionKey(firstSegment) ?? defaultVersion;
  }, [wikiPathname, defaultVersion]);

  const tabs = useMemo<readonly MobileShellTab[]>(() => [
    {
      key: 'characters',
      label: t('characters'),
      icon: Users,
      href: inWorkshop ? workshopListPath('character') : versionPath(version),
      active: section === 'character' && !onRankings,
    },
    {
      key: 'lore',
      label: t('lore'),
      icon: BookOpen,
      href: inWorkshop ? workshopListPath('lore') : loreIndexPath(version),
      active: section === 'lore',
    },
    {
      key: 'fortunes',
      label: t('fortunes'),
      icon: Sparkles,
      href: fortuneIndexPath(version),
      active: section === 'fortune',
    },
    {
      key: 'changelog',
      label: t('changelog'),
      icon: History,
      href: '/changelog',
      active: section === 'changelog',
    },
    {
      key: 'workshop',
      standalone: true,
      label: t('workshop'),
      icon: Store,
      href: ZONE_PATHS.workshop.basePath,
      external: true,
    },
  ], [inWorkshop, onRankings, section, version, t]);

  const menuFooterItems = useMemo<readonly MobileShellMenuItem[]>(() => [
    notificationMenuItem,
    themeMenuItem,
    {
      kind: 'action',
      key: 'settings',
      label: t('settings'),
      icon: Settings,
      onSelect: () => openSettings(),
    },
  ], [notificationMenuItem, openSettings, themeMenuItem, t]);

  return (
    <MobileShell
      tabs={tabs}
      brand={t('brand')}
      brandMarkSrc="/daoyuan-logo.png"
      title={section ? t(section === 'character' ? 'characters' : section === 'fortune' ? 'fortunes' : section) : t('catalog')}
      scrollToTop={section !== undefined}
      menuFooterItems={menuFooterItems}
      menuBadgeCount={notificationUnreadCount}
      linkComponent={WikiMobileShellLink}
      hideChrome={section === undefined}
      navigationLabel={t('mobileNavigation')}
    >
      {children}
    </MobileShell>
  );
}
