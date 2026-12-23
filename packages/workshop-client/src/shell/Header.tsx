'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { normalizeAuthReturnToLocation } from '@daoyuan/auth/contracts';
import { DocumentLink } from '@daoyuan/ui/document-link';
import { Button } from '@daoyuan/ui/button';
import { ThemeToggle, useThemeMode } from '@daoyuan/ui/theme';
import { ArrowUpRight, BookOpen, House, Menu, Moon, Settings, Sun } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';

import type { AccountSettingsSection } from '@daoyuan/ui/account-settings-dialog';
import { Topbar, TopbarMenu } from '@daoyuan/ui/topbar';

import { HeaderActionsContext, type HeaderSidebarControl } from './HeaderActions';
import { WorkshopAccountSettingsDialog } from './WorkshopAccountSettingsDialog';
import { NavigationLink } from './NavigationLink';
import { NavIcon } from './NavIcon';
import type { WorkshopShellNavigation } from './navigation';
import {
  WorkshopSideDrawerContent,
  WorkshopSideDrawerDescription,
  WorkshopSideDrawerTitle,
  WorkshopOverlayHeader,
} from './WorkshopOverlay';
import { SideDrawer, SideDrawerClose, SideDrawerTrigger } from '@daoyuan/ui/side-drawer';
import { useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';
import { useEmbedMode } from './use-embed-mode';

export function Header({
  navigation,
  reportingAvailable,
  search,
  notificationAction,
  brandAccessory,
  leadingRef,
  sidebar,
  accountSettingsSections,
}: Readonly<{
  navigation: WorkshopShellNavigation;
  reportingAvailable: boolean;
  /** Search control of the current route, supplied by its owner. */
  search?: ReactNode;
  /** Notification entry, supplied by the configured notification owner. */
  notificationAction?: ReactNode;
  brandAccessory?: ReactNode;
  leadingRef?: (element: HTMLDivElement | null) => void;
  /** The page sidebar the leading toggle opens and collapses: the directory's, or one a page registered. */
  sidebar?: HeaderSidebarControl | null;
  accountSettingsSections?: readonly AccountSettingsSection[];
}>) {
  const translateCopy = useTranslations(messages);
  const auth = useWorkshopBrowserAuth();
  const [headerActionsTarget, setHeaderActionsTarget] = useState<HTMLDivElement | null>(null);
  const embedMode = useEmbedMode();
  const { mode: themeMode, toggleMode: toggleThemeMode } = useThemeMode();
  const embedded = embedMode === 'embed';
  const mobileNavigationTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  // Links stay links: they close the drawer through its state, not a Close part.
  const closeMobileNavigation = () => { setMobileNavigationOpen(false); };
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
          {/* The leading slot is never empty: a page with no back link and no sidebar to collapse gets Home. */}
          {sidebar ? null : (
            <NavigationLink className="c-back-button c-workshop-header__home" href={navigation.home}
              aria-label={translateCopy("workshopheader.backToHome")} title={translateCopy("workshopheader.backToHome")}>
              <House aria-hidden="true" />
            </NavigationLink>
          )}
          {sidebar ? (
            <button type="button" className="c-topbar__icon c-workshop-header__sidebar-toggle" aria-label={sidebar.label}
              aria-expanded={sidebar.expanded} aria-controls={sidebar.controls} onClick={sidebar.onToggle}>
              <Menu aria-hidden="true" />
            </button>
          ) : null}
          <div className="c-workshop-header__brand">
            <NavigationLink className="c-topbar__brand" href={navigation.home}>
              {translateCopy("workshopheader.daoyuan")}<em>{translateCopy("workshopheader.workshop")}</em>
            </NavigationLink>
            {brandAccessory}
          </div>
          <TopbarMenu label={navigation.items.find((item) => item.active)?.label ?? translateCopy("workshopheader.daoyuanWorkshop")}>
            <nav aria-label={translateCopy("workshopheader.daoyuanWorkshopMainNavigation")}>
              {navigation.items.map((item) => (
                <NavigationLink key={item.href} href={item.href}
                  aria-current={item.active ? 'page' : undefined}
                  {...(item.isolatedWhenEmbedded && embedded
                    ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                  <NavIcon name={item.icon} aria-hidden="true" />
                  {item.label}
                  {item.isolatedWhenEmbedded && embedded
                    ? <span className="sr-only">{translateCopy("workshopheader.opensInANewWindow")}</span> : null}
                </NavigationLink>
              ))}
            </nav>
          </TopbarMenu>
          {search}
          <div className="c-topbar__actions">
            {notificationAction}
            <ThemeToggle />
            <button type="button" className="c-topbar__icon" aria-label={translateCopy("workshopheader.settings")} aria-haspopup="dialog"
              onClick={(event) => openAccountSettings(event.currentTarget)}>
              <Settings aria-hidden="true" />
            </button>
            {embedMode === 'independent' ? <DocumentLink href="/" className="c-topbar__exit" aria-label={translateCopy("workshopheader.returnToDaoyuanWiki")}><BookOpen aria-hidden="true" /><span>{translateCopy("workshopheader.wiki")}</span><ArrowUpRight aria-hidden="true" /></DocumentLink> : null}
            {brandAccessory ? <div ref={setHeaderActionsTarget} className="c-workshop-header__actions" /> : null}
          </div>

          <div className="c-workshop-header__mobile">
            {navigation.shortcut ? (
              <Button asChild size="sm">
                <NavigationLink href={navigation.shortcut.href}>
                  {navigation.shortcut.label}
                </NavigationLink>
              </Button>
            ) : null}
            <SideDrawer
              open={mobileNavigationOpen}
              onOpenChange={setMobileNavigationOpen}
              swipeDirection="right"
            >
              <SideDrawerTrigger
                render={(
                  <Button
                    ref={mobileNavigationTriggerRef}
                    variant="outline"
                    size="icon-sm"
                    aria-label={translateCopy("workshopheader.openNavigationMenu")}
                  />
                )}
              >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M2 4h12M2 8h12M2 12h12"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
              </SideDrawerTrigger>
              <WorkshopSideDrawerContent
                className="c-workshop-sheet"
                aria-label={translateCopy("workshopheader.navigationMenu")}
                closeLabel={translateCopy("workshopheader.closeNavigationMenu")}
                size="compact"
              >
                <WorkshopOverlayHeader>
                  <WorkshopSideDrawerTitle>{translateCopy("workshopheader.daoyuanWorkshop")}</WorkshopSideDrawerTitle>
                  <WorkshopSideDrawerDescription>
                    {translateCopy("workshopheader.browsePublishAndManageOfficialDaoyuanDlcAndCommunity")}</WorkshopSideDrawerDescription>
                </WorkshopOverlayHeader>
                <nav className="c-workshop-sheet__nav" aria-label={translateCopy("workshopheader.daoyuanWorkshopMobileNavigation")}>
                  <div className="c-workshop-sheet__primary">
                    {navigation.items.map((item) => (
                      <NavigationLink
                        key={item.href}
                        className="c-workshop-sheet__link"
                        href={item.href}
                        aria-current={item.active ? 'page' : undefined}
                        onClick={closeMobileNavigation}
                        {...(
                          item.isolatedWhenEmbedded && embedded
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
                          {item.isolatedWhenEmbedded && embedded ? (
                            <span className="sr-only">{translateCopy("workshopheader.opensInANewWindow")}</span>
                          ) : null}
                          <NavIcon
                            className="c-workshop-sheet__chevron"
                            name="chevron"
                            aria-hidden="true"
                          />
                      </NavigationLink>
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
                    <SideDrawerClose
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
                    </SideDrawerClose>
                    {embedMode === 'independent' ? (
                      <DocumentLink
                        className="c-workshop-sheet__link c-workshop-sheet__link--wiki"
                        href="/"
                        onClick={closeMobileNavigation}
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
                      </DocumentLink>
                    ) : null}
                  </div>
                </nav>
              </WorkshopSideDrawerContent>
            </SideDrawer>
          </div>
        </Topbar>
        {auth.dialog ? (
          <WorkshopAccountSettingsDialog
            reportingAvailable={reportingAvailable}
            sections={accountSettingsSections}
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
                  initialError: auth.dialog.initialError,
                  onConsumerAuthorized: auth.completeConsumerAuthorization,
                }
              : {})}
          />
        ) : null}
      </header>
    </HeaderActionsContext.Provider>
  );
}
