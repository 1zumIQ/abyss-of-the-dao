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
import {
  normalizeVersionKey,
  versionPath,
} from '@daoyuan/content/versioning/normalization';
import type { VersionKey } from '@daoyuan/content/versioning/policy';
import {
  MobileShell,
  type MobileShellLinkComponentProps,
  type MobileShellMenuItem,
  type MobileShellTab,
  useMobileShellThemeMenuItem,
} from '@daoyuan/ui/mobile-shell';

import { useAuth } from '@/modules/auth/client/AuthProvider';
import { fortuneIndexPath } from '@daoyuan/catalog-data/domain/fortune-routes';
import { useUserPreferences } from '@/modules/catalog/preferences/client/UserPreferencesProvider';
import { WikiMainNavigationLink } from '@daoyuan/wiki-ui/shell/WikiMainNavigationLink';

function WikiMobileShellLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <WikiMainNavigationLink href={href as Route} {...props} />;
}

type WikiMobileSection = 'character' | 'lore' | 'fortune' | 'changelog';


function resolveWikiMobileSection(pathname: string): WikiMobileSection | undefined {
  const segments = pathname.split('/').filter(Boolean);
  const [first, second] = segments;

  if (first === 'changelog') return 'changelog';
  // Rankings share the character section chrome and active tab.
  if (first === 'applause') return 'character';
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

  // Resolve section and version from the underlying Wiki route for modals.
  const wikiPathname = pathname.startsWith('/modal/')
    ? pathname.slice('/modal'.length)
    : pathname;
  const section = resolveWikiMobileSection(wikiPathname);
  const version: VersionKey = useMemo(() => {
    const firstSegment = wikiPathname.split('/').filter(Boolean)[0];
    return normalizeVersionKey(firstSegment) ?? defaultVersion;
  }, [wikiPathname, defaultVersion]);

  const tabs = useMemo<readonly MobileShellTab[]>(() => [
    {
      key: 'characters',
      label: t('characters'),
      icon: Users,
      href: versionPath(version),
      active: section === 'character',
    },
    {
      key: 'lore',
      label: t('lore'),
      icon: BookOpen,
      href: loreIndexPath(version),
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
      href: '/workshop',
      external: true,
    },
  ], [section, version, t]);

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
