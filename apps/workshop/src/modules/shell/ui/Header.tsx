'use client';

import { publicPathname } from '@daoyuan/i18n/routing';

import { publicPageRoute } from '@/platform/navigation/public-page-route';

import { NotificationBell } from '@daoyuan/notifications/ui/notification-center';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/ui/messages';


import { normalizeAuthReturnToLocation } from '@daoyuan/auth/contracts';
import { Button } from '@daoyuan/ui/button';
import { ThemeToggle, useThemeMode } from '@daoyuan/ui/theme';
import { ArrowUpRight, BookOpen, Menu, Moon, Settings, Sun } from 'lucide-react';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import { useRef, useState, type ReactNode } from 'react';

import { Topbar, TopbarMenu } from '@daoyuan/ui/topbar';

import { HeaderSearch } from './HeaderSearch';
import { HeaderActionsContext } from './HeaderActions';
import { WorkshopAccountSettingsDialog } from './WorkshopAccountSettingsDialog';
import { NavigationLink } from './NavigationLink';
import { NavIcon, type NavIconName } from './NavIcon';
import {
  WorkshopDrawer,
  WorkshopDrawerClose,
  WorkshopDrawerContent,
  WorkshopDrawerDescription,
  WorkshopDrawerTitle,
  WorkshopDrawerTrigger,
  WorkshopOverlayHeader,
} from './WorkshopOverlay';
import { useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';
import { useEmbedMode } from './use-embed-mode';

interface NavItem {
  href: Route;
  icon: NavIconName;
  label: string;
  isActive: (pathname: string) => boolean;
}



export function Header({
  brandAccessory,
  leadingRef,
  sidebarOpen,
  onToggleSidebar,
}: Readonly<{
  brandAccessory?: ReactNode;
  leadingRef?: (element: HTMLDivElement | null) => void;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  const NAV_ITEMS: readonly NavItem[] = [
  {
    href: publicPageRoute('/workshop'),
    icon: 'catalog',
    label: translateCopy("navItems.publicDirectory"),
    isActive: (pathname) =>
      pathname === '/workshop' ||
      pathname.startsWith('/workshop/packages') ||
      pathname.startsWith('/workshop/publishers'),
  },
  {
    href: publicPageRoute('/workshop/configurations'),
    icon: 'preview',
    label: translateCopy("navItems.localPreview"),
    isActive: (pathname) => pathname.startsWith('/workshop/configurations'),
  },
  {
    href: publicPageRoute('/workshop/dashboard'),
    icon: 'authoring',
    label: translateCopy("workshopheader.creationCenter"),
    isActive: (pathname) =>
      pathname.startsWith('/workshop/dashboard') ||
      pathname.startsWith('/workshop/drafts') ||
      pathname.startsWith('/workshop/create'),
  },
  {
    href: publicPageRoute('/workshop/admin/packages'),
    icon: 'governance',
    label: translateCopy("navItems.administration"),
    isActive: (pathname) =>
      pathname.startsWith('/workshop/admin') ||
      pathname.startsWith('/workshop/review'),
  },
];
  const pathname = publicPathname(usePathname() ?? '', '/workshop');
  const creatorActive = NAV_ITEMS[2].isActive(pathname);
  const auth = useWorkshopBrowserAuth();
  const [headerActionsTarget, setHeaderActionsTarget] = useState<HTMLDivElement | null>(null);
  const embedMode = useEmbedMode();
  const { mode: themeMode, toggleMode: toggleThemeMode } = useThemeMode();
  const openAdministrationInNewWindow = embedMode === 'embed';
  const mobileNavigationTriggerRef = useRef<HTMLButtonElement | null>(null);
  const accountSettingsFocusReturnTarget = auth.dialog?.kind === 'settings'
    ? auth.dialog.focusReturnTarget
    : undefined;

  function openAccountSettings(opener: HTMLElement): void {
    auth.openSettings(
      normalizeAuthReturnToLocation(window.location) ?? '/workshop',
      opener,
    );
  }

  function restoreAccountSettingsFocus(event: Event): void {
    if (!accountSettingsFocusReturnTarget?.isConnected) return;
    event.preventDefault();
    accountSettingsFocusReturnTarget.focus({ preventScroll: true });
  }

  return (
    <HeaderActionsContext.Provider value={headerActionsTarget}>
      <header className="c-workshop-header c-app-entrance__topbar">
        <Topbar className="c-app-entrance__cascade">
          <div ref={leadingRef} className="c-workshop-header__leading" />
          {onToggleSidebar ? (
            <button type="button" className="c-topbar__icon" aria-label={translateCopy("workshopheader.toggleDirectorySidebar")}
              aria-expanded={sidebarOpen} aria-controls="workshop-directory-sidebar" onClick={onToggleSidebar}>
              <Menu aria-hidden="true" />
            </button>
          ) : null}
          <div className="c-workshop-header__brand">
            <NavigationLink className="c-topbar__brand" href={publicPageRoute('/workshop')}>
              {translateCopy("workshopheader.daoyuan")}<em>{translateCopy("workshopheader.workshop")}</em>
            </NavigationLink>
            {brandAccessory}
          </div>
          <TopbarMenu label={NAV_ITEMS.find((item) => item.isActive(pathname))?.label ?? translateCopy("workshopheader.daoyuanWorkshop")}>
            <nav aria-label={translateCopy("workshopheader.daoyuanWorkshopMainNavigation")}>
              {NAV_ITEMS.map((item) => (
                <NavigationLink key={item.href} href={item.href}
                  aria-current={item.isActive(pathname) ? 'page' : undefined}
                  {...(item.href.startsWith('/workshop/admin') && openAdministrationInNewWindow
                    ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                  <NavIcon name={item.icon} aria-hidden="true" />
                  {item.label}
                  {item.href.startsWith('/workshop/admin') && openAdministrationInNewWindow
                    ? <span className="sr-only">{translateCopy("workshopheader.opensInANewWindow")}</span> : null}
                </NavigationLink>
              ))}
            </nav>
          </TopbarMenu>
          <HeaderSearch action={pathname as import('next').Route} directory={pathname === '/workshop' || pathname.startsWith('/workshop/publishers/')} />
          <div className="c-topbar__actions">
            <NotificationBell className="c-topbar__icon" />
            <ThemeToggle />
            <button type="button" className="c-topbar__icon" aria-label={translateCopy("workshopheader.settings")} aria-haspopup="dialog"
              onClick={(event) => openAccountSettings(event.currentTarget)}>
              <Settings aria-hidden="true" />
            </button>
            {embedMode === 'independent' ? <a href="/" className="c-topbar__exit" aria-label={translateCopy("workshopheader.returnToDaoyuanWiki")}><BookOpen aria-hidden="true" /><span>WIKI</span><ArrowUpRight aria-hidden="true" /></a> : null}
            {brandAccessory ? <div ref={setHeaderActionsTarget} className="c-workshop-header__actions" /> : null}
          </div>

          <div className="c-workshop-header__mobile">
            {!creatorActive ? (
              <Button asChild size="sm">
                <NavigationLink
                  href={publicPageRoute('/workshop/dashboard')}
                >
                  {translateCopy("workshopheader.creationCenter")}</NavigationLink>
              </Button>
            ) : null}
            <WorkshopDrawer>
              <WorkshopDrawerTrigger asChild>
                <Button
                  ref={mobileNavigationTriggerRef}
                  variant="outline"
                  size="icon-sm"
                  aria-label={translateCopy("workshopheader.openNavigationMenu")}
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M2 4h12M2 8h12M2 12h12"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </Button>
              </WorkshopDrawerTrigger>
              <WorkshopDrawerContent
                className="c-workshop-sheet"
                aria-label={translateCopy("workshopheader.navigationMenu")}
                closeLabel={translateCopy("workshopheader.closeNavigationMenu")}
                size="compact"
              >
                <WorkshopOverlayHeader>
                  <WorkshopDrawerTitle>{translateCopy("workshopheader.daoyuanWorkshop")}</WorkshopDrawerTitle>
                  <WorkshopDrawerDescription>
                    {translateCopy("workshopheader.browsePublishAndManageOfficialDaoyuanDlcAndCommunity")}</WorkshopDrawerDescription>
                </WorkshopOverlayHeader>
                <nav className="c-workshop-sheet__nav" aria-label={translateCopy("workshopheader.daoyuanWorkshopMobileNavigation")}>
                  <div className="c-workshop-sheet__primary">
                    {NAV_ITEMS.map((item) => (
                      <WorkshopDrawerClose asChild key={item.href}>
                        <NavigationLink
                          className="c-workshop-sheet__link"
                          href={item.href}
                          aria-current={item.isActive(pathname) ? 'page' : undefined}
                          {...(
                            item.href.startsWith('/workshop/admin') &&
                            openAdministrationInNewWindow
                              ? { target: '_blank', rel: 'noopener noreferrer' }
                              : {}
                          )}
                        >
                          <NavIcon
                            className="c-workshop-sheet__link-icon"
                            name={item.icon}
                            aria-hidden="true"
                          />
                          <span>{item.label}</span>
                          {item.href.startsWith('/workshop/admin') &&
                          openAdministrationInNewWindow ? (
                            <span className="sr-only">{translateCopy("workshopheader.opensInANewWindow")}</span>
                          ) : null}
                          <NavIcon
                            className="c-workshop-sheet__chevron"
                            name="chevron"
                            aria-hidden="true"
                          />
                        </NavigationLink>
                      </WorkshopDrawerClose>
                    ))}
                  </div>
                  <div className="c-workshop-sheet__exit">
                    <button
                      type="button"
                      className="c-workshop-sheet__link"
                      onClick={toggleThemeMode}
                    >
                      {themeMode === 'dark' ? (
                        <Sun
                          className="c-workshop-sheet__link-icon"
                          aria-hidden="true"
                        />
                      ) : (
                        <Moon
                          className="c-workshop-sheet__link-icon"
                          aria-hidden="true"
                        />
                      )}
                      <span>{themeMode === 'dark' ? translateCopy("workshopheader.lightMode") : translateCopy("workshopheader.darkMode")}</span>
                    </button>
                    <WorkshopDrawerClose asChild>
                      <button
                        type="button"
                        className="c-workshop-sheet__link"
                        aria-haspopup="dialog"
                        onClick={(event) => openAccountSettings(
                          mobileNavigationTriggerRef.current ?? event.currentTarget,
                        )}
                      >
                        <NavIcon
                          className="c-workshop-sheet__link-icon"
                          name="settings"
                          aria-hidden="true"
                        />
                        <span>{translateCopy("workshopheader.settings")}</span>
                        <NavIcon
                          className="c-workshop-sheet__chevron"
                          name="chevron"
                          aria-hidden="true"
                        />
                      </button>
                    </WorkshopDrawerClose>
                    {embedMode === 'independent' ? (
                      <WorkshopDrawerClose asChild>
                        <a
                          className="c-workshop-sheet__link c-workshop-sheet__link--wiki"
                          href="/"
                        >
                          <NavIcon
                            className="c-workshop-sheet__link-icon"
                            name="wiki"
                            aria-hidden="true"
                          />
                          <span>{translateCopy("workshopheader.returnToDaoyuanWiki")}</span>
                          <NavIcon
                            className="c-workshop-sheet__chevron"
                            name="chevron"
                            aria-hidden="true"
                          />
                        </a>
                      </WorkshopDrawerClose>
                    ) : null}
                  </div>
                </nav>
              </WorkshopDrawerContent>
            </WorkshopDrawer>
          </div>
        </Topbar>
        {auth.dialog ? (
          <WorkshopAccountSettingsDialog
            key={auth.dialog.kind === 'consumer'
              ? auth.dialog.consumerPolicyId
              : 'settings'}
            open
            onOpenChange={(open) => {
              if (!open) auth.closeDialog();
            }}
            onCloseAutoFocus={restoreAccountSettingsFocus}
            returnTo={auth.dialog.returnTo}
            {...(auth.dialog.kind === 'consumer'
              ? {
                  consumerPolicyId: auth.dialog.consumerPolicyId,
                  initialErrorKey: auth.dialog.initialErrorKey,
                  onConsumerAuthorized: auth.completeConsumerAuthorization,
                }
              : {})}
          />
        ) : null}
      </header>
    </HeaderActionsContext.Provider>
  );
}
