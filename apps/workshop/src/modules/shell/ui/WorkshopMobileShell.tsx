'use client';

import { publicPathname } from '@daoyuan/i18n/routing';
import { useNotificationMenuItem, useNotificationUnreadCount } from '@daoyuan/notifications/ui/notification-center';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/ui/messages';


import { BookOpen, Library, PenSquare, Settings, ShieldCheck } from 'lucide-react';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import { useMemo, useRef, type ReactNode } from 'react';


import { normalizeAuthReturnToLocation } from '@daoyuan/auth/contracts';
import {
  MobileShell,
  type MobileShellLinkComponentProps,
  type MobileShellMenuItem,
  type MobileShellTab,
  useMobileShellThemeMenuItem,
} from '@daoyuan/ui/mobile-shell';

import { WorkshopNavigationLink } from './WorkshopNavigationLink';
import { useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';
import { useWorkshopEmbedMode } from './useWorkshopEmbedMode';

function WorkshopMobileShellLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <WorkshopNavigationLink href={href as Route} {...props} />;
}

function resolveWorkshopMobileTitle(pathname: string, locale: Locale = DEFAULT_LOCALE): string {
  if (pathname.startsWith('/workshop/configurations')) return translate(messages, locale, "resolveworkshopmobiletitle.configuration");
  if (
    pathname.startsWith('/workshop/dashboard') ||
    pathname.startsWith('/workshop/drafts') ||
    pathname.startsWith('/workshop/create')
  ) {
    return translate(messages, locale, "workshopheader.creationCenter");
  }
  if (pathname.startsWith('/workshop/admin') || pathname.startsWith('/workshop/review')) {
    return translate(messages, locale, "navItems.administration");
  }
  return translate(messages, locale, "navItems.publicDirectory");
}

export function WorkshopMobileShell({ children }: { children?: ReactNode }) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const pathname = publicPathname(usePathname() ?? '', '/workshop');
  const auth = useWorkshopBrowserAuth();
  const embedMode = useWorkshopEmbedMode();
  const openAdministrationInNewWindow = embedMode === 'embed';
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const themeMenuItem = useMobileShellThemeMenuItem();
  const notificationMenuItem = useNotificationMenuItem();
  const notificationUnreadCount = useNotificationUnreadCount();
  const isDirectorySection =
    pathname === '/workshop' ||
    pathname.startsWith('/workshop/packages') ||
    pathname.startsWith('/workshop/publishers');

  const tabs = useMemo<readonly MobileShellTab[]>(() => [
    {
      key: 'catalog',
      label: translateCopy("workshopmobileshell.directory"),
      icon: Library,
      href: '/workshop',
      active: isDirectorySection,
    },
    {
      key: 'configurations',
      label: translateCopy("workshopheader.settings"),
      ariaLabel: translateCopy("workshopmobileshell.localConfiguration"),
      icon: Settings,
      href: '/workshop/configurations',
      active: pathname.startsWith('/workshop/configurations'),
    },
    {
      key: 'authoring',
      label: translateCopy("workshopmobileshell.create"),
      icon: PenSquare,
      href: '/workshop/dashboard',
      active:
        pathname.startsWith('/workshop/dashboard') ||
        pathname.startsWith('/workshop/drafts') ||
        pathname.startsWith('/workshop/create'),
    },
    {
      key: 'administration',
      label: translateCopy("workshopmobileshell.admin"),
      ariaLabel: openAdministrationInNewWindow
        ? translateCopy("workshopmobileshell.adminOpensInANewWindow")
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
      standalone: true,
      label: 'WIKI',
      icon: BookOpen,
      href: '/',
      external: true,
      hidden: embedMode === 'embed',
    },
  ], [pathname, embedMode, isDirectorySection, openAdministrationInNewWindow, translateCopy]);

  const menuFooterItems = useMemo<readonly MobileShellMenuItem[]>(() => [
    notificationMenuItem,
    themeMenuItem,
    {
      kind: 'action',
      key: 'settings',
      label: translateCopy("workshopheader.settings"),
      ariaLabel: translateCopy("workshopmobileshell.accountSettings"),
      icon: Settings,
      onSelect: () => {
        auth.openSettings(
          normalizeAuthReturnToLocation(window.location) ?? '/workshop',
          menuTriggerRef.current ?? undefined,
        );
      },
    },
  ], [auth, notificationMenuItem, themeMenuItem, translateCopy]);

  return (
    <MobileShell
      tabs={tabs}
      brand={translateCopy("workshopheader.daoyuanWorkshop")}
      brandMarkSrc="/daoyuan-logo.png"
      title={resolveWorkshopMobileTitle(pathname, locale)}
      scrollToTop
      menuFooterItems={menuFooterItems}
      menuBadgeCount={notificationUnreadCount}
      menuTriggerRef={menuTriggerRef}
      linkComponent={WorkshopMobileShellLink}
      navigationLabel={translateCopy("workshopmobileshell.daoyuanWorkshopTabNavigation")}
    >
      {children}
    </MobileShell>
  );
}
