'use client';

import { BookOpen, Library, PenSquare, Settings, ShieldCheck } from 'lucide-react';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import { useMemo, useRef, type ReactNode } from 'react';

import { normalizeAuthReturnToLocation } from '@daoyuan/auth/contracts';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import {
  MobileShell,
  type MobileShellLinkComponentProps,
  type MobileShellMenuItem,
  type MobileShellTab,
  useMobileShellThemeMenuItem,
} from '@daoyuan/ui/mobile-shell';

import { useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';
import { useWorkshopEmbedMode } from './useWorkshopEmbedMode';

function WorkshopMobileShellLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <IntentPrefetchLink href={href as Route} prefetchMode="full" {...props} />;
}

function resolveWorkshopMobileTitle(pathname: string): string {
  if (pathname.startsWith('/workshop/configurations')) return '本地配置预览';
  if (
    pathname.startsWith('/workshop/dashboard') ||
    pathname.startsWith('/workshop/drafts') ||
    pathname.startsWith('/workshop/create')
  ) {
    return '创作中心';
  }
  if (pathname.startsWith('/workshop/admin') || pathname.startsWith('/workshop/review')) {
    return '管理中心';
  }
  return '公开目录';
}

export function WorkshopMobileShell({ children }: { children?: ReactNode }) {
  const pathname = usePathname() ?? '';
  const auth = useWorkshopBrowserAuth();
  const embedMode = useWorkshopEmbedMode();
  const openAdministrationInNewWindow = embedMode === 'embed';
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const themeMenuItem = useMobileShellThemeMenuItem();
  // 草稿编辑器自带移动顶条,不叠加全局 chrome
  const hideChrome = pathname.startsWith('/workshop/drafts/');
  const isDirectorySection =
    pathname === '/workshop' ||
    pathname.startsWith('/workshop/packages') ||
    pathname.startsWith('/workshop/publishers');

  const tabs = useMemo<readonly MobileShellTab[]>(() => [
    {
      key: 'catalog',
      label: '目录',
      icon: Library,
      href: '/workshop',
      active: isDirectorySection,
    },
    {
      key: 'configurations',
      label: '设置',
      ariaLabel: '本地配置',
      icon: Settings,
      href: '/workshop/configurations',
      active: pathname.startsWith('/workshop/configurations'),
    },
    {
      key: 'authoring',
      label: '创作',
      icon: PenSquare,
      href: '/workshop/dashboard',
      active:
        pathname.startsWith('/workshop/dashboard') ||
        pathname.startsWith('/workshop/drafts') ||
        pathname.startsWith('/workshop/create'),
    },
    {
      key: 'administration',
      label: '管理',
      ariaLabel: openAdministrationInNewWindow
        ? '管理（在新窗口打开）'
        : undefined,
      icon: ShieldCheck,
      href: '/workshop/admin/packages',
      active: pathname.startsWith('/workshop/admin') || pathname.startsWith('/workshop/review'),
      ...(openAdministrationInNewWindow
        ? { external: true, target: '_blank', rel: 'noopener noreferrer' }
        : {}),
    },
    {
      key: 'wiki',
      label: 'WIKI',
      icon: BookOpen,
      href: '/',
      external: true,
      hidden: embedMode === 'embed',
    },
  ], [pathname, embedMode, isDirectorySection, openAdministrationInNewWindow]);

  const menuFooterItems = useMemo<readonly MobileShellMenuItem[]>(() => [
    themeMenuItem,
    {
      kind: 'action',
      key: 'settings',
      label: '设置',
      ariaLabel: '账户设置',
      icon: Settings,
      onSelect: () => {
        auth.openSettings(
          normalizeAuthReturnToLocation(window.location) ?? '/workshop',
          menuTriggerRef.current ?? undefined,
        );
      },
    },
  ], [auth, themeMenuItem]);

  return (
    <MobileShell
      tabs={tabs}
      brand="道渊工坊"
      brandMarkSrc="/daoyuan-logo.png"
      title={resolveWorkshopMobileTitle(pathname)}
      scrollToTop={isDirectorySection}
      menuFooterItems={menuFooterItems}
      menuTriggerRef={menuTriggerRef}
      linkComponent={WorkshopMobileShellLink}
      hideChrome={hideChrome}
      navigationLabel="Workshop 标签导航"
    >
      {children}
    </MobileShell>
  );
}
