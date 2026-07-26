'use client';

import { BookOpen, Library, PenSquare, Settings, ShieldCheck } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo, type ReactNode } from 'react';

import { normalizeAuthReturnToLocation } from '@daoyuan/auth/contracts';
import {
  MobileShell,
  type MobileShellLinkComponentProps,
  type MobileShellTab,
} from '@daoyuan/ui/mobile-shell';

import { useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';
import { useWorkshopEmbedMode } from './useWorkshopEmbedMode';

function WorkshopMobileShellLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <Link href={href as Route} {...props} />;
}

function resolveWorkshopMobileTitle(pathname: string): string {
  if (pathname.startsWith('/workshop/configurations')) return '本地预览';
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
  // 草稿编辑器自带移动顶条,不叠加全局 chrome
  const hideChrome = pathname.startsWith('/workshop/drafts/');

  const tabs = useMemo<readonly MobileShellTab[]>(() => [
    {
      key: 'catalog',
      label: '目录',
      icon: Library,
      href: '/workshop',
      active:
        pathname === '/workshop' ||
        pathname.startsWith('/workshop/packages') ||
        pathname.startsWith('/workshop/publishers'),
    },
    {
      key: 'configurations',
      label: '设置',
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
  ], [pathname, embedMode, openAdministrationInNewWindow]);

  function openAccountSettings(): void {
    auth.openSettings(
      normalizeAuthReturnToLocation(window.location) ?? '/workshop',
    );
  }

  const menuFooter = (
    <button
      type="button"
      className="c-mobile-menu__action"
      aria-haspopup="dialog"
      onClick={openAccountSettings}
    >
      <Settings aria-hidden="true" />
      <span>设置</span>
    </button>
  );

  return (
    <MobileShell
      tabs={tabs}
      title={resolveWorkshopMobileTitle(pathname)}
      menuFooter={menuFooter}
      linkComponent={WorkshopMobileShellLink}
      hideChrome={hideChrome}
      navigationLabel="Workshop 标签导航"
    >
      {children}
    </MobileShell>
  );
}
