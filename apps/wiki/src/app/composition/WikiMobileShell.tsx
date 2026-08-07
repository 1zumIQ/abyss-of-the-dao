'use client';

import { BookOpen, History, Settings, Sparkles, Store, Sun, Users } from 'lucide-react';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import { useMemo, type ReactNode } from 'react';

import { loreIndexPath } from '@daoyuan/catalog/lore/routes';
import {
  normalizeVersionKey,
  versionPath,
} from '@daoyuan/catalog/versioning/normalization';
import type { VersionKey } from '@daoyuan/catalog/versioning/policy';
import {
  MobileShell,
  type MobileShellLinkComponentProps,
  type MobileShellMenuItem,
  type MobileShellTab,
} from '@daoyuan/ui/mobile-shell';
import { useThemeMode } from '@daoyuan/ui/theme';

import { useAuth } from '@/modules/auth/client/AuthProvider';
import { fortuneIndexPath } from '@/modules/catalog/fortune/routes';
import { useUserPreferences } from '@/modules/catalog/preferences/client/UserPreferencesProvider';
import { WikiMainNavigationLink } from '@/shared/ui/WikiMainNavigationLink';

function WikiMobileShellLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <WikiMainNavigationLink href={href as Route} {...props} />;
}

type WikiMobileSection = 'character' | 'lore' | 'fortune' | 'changelog';

const SECTION_TITLES: Record<WikiMobileSection, string> = {
  character: '人物小全',
  lore: '设定集',
  fortune: '气运库',
  changelog: '更新日志',
};

function resolveWikiMobileSection(pathname: string): WikiMobileSection | undefined {
  const segments = pathname.split('/').filter(Boolean);
  const [first, second] = segments;

  if (first === 'changelog') return 'changelog';
  // 热度榜作为人物小全的一部分,共享人物区段的移动端 chrome 与标签高亮
  if (first === 'applause') return 'character';
  if (first !== undefined && !normalizeVersionKey(first)) return undefined;
  if (second === 'lore') return 'lore';
  if (second === 'fortunes') return 'fortune';
  return 'character';
}

export function WikiMobileShell({ children }: { children?: ReactNode }) {
  const pathname = usePathname() ?? '';
  const { defaultVersion } = useUserPreferences();
  const { openSettings } = useAuth();
  const { mode: themeMode, setMode: setThemeMode } = useThemeMode();

  // 路由模态以 /modal/* 内部路径渲染,按底层 wiki 路由解析区段与版本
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
      label: '人物',
      icon: Users,
      href: versionPath(version),
      active: section === 'character',
    },
    {
      key: 'lore',
      label: '设定',
      icon: BookOpen,
      href: loreIndexPath(version),
      active: section === 'lore',
    },
    {
      key: 'fortunes',
      label: '气运',
      icon: Sparkles,
      href: fortuneIndexPath(version),
      active: section === 'fortune',
    },
    {
      key: 'changelog',
      label: '变更',
      icon: History,
      href: '/changelog',
      active: section === 'changelog',
    },
    {
      key: 'workshop',
      label: '工坊',
      icon: Store,
      href: '/workshop',
      external: true,
    },
  ], [section, version]);

  const menuFooterItems = useMemo<readonly MobileShellMenuItem[]>(() => [
    {
      kind: 'toggle',
      key: 'theme',
      label: '亮色模式',
      icon: Sun,
      checked: themeMode === 'light',
      onCheckedChange: (checked) => setThemeMode(checked ? 'light' : 'dark'),
    },
    {
      kind: 'action',
      key: 'settings',
      label: '设置',
      icon: Settings,
      onSelect: () => openSettings(),
    },
  ], [openSettings, themeMode, setThemeMode]);

  return (
    <MobileShell
      tabs={tabs}
      brand="道渊 WIKI"
      brandMarkSrc="/daoyuan-logo.png"
      title={section ? SECTION_TITLES[section] : '目录'}
      scrollToTop={section !== undefined}
      menuFooterItems={menuFooterItems}
      linkComponent={WikiMobileShellLink}
      hideChrome={section === undefined}
      navigationLabel="Wiki 移动端标签导航"
    >
      {children}
    </MobileShell>
  );
}
