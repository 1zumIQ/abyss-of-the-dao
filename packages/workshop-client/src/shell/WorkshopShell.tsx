'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { useState, type ReactNode } from 'react';
import { cn } from '@daoyuan/ui/cn';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload-availability';
import { InPageAnchor } from '@daoyuan/ui/in-page-anchor';
import type { AccountSettingsSection } from '@daoyuan/ui/account-settings-dialog';
import type { MobileShellMenuItem } from '@daoyuan/ui/mobile-shell';
import { useSidebarState } from '@daoyuan/ui/sidebar-state';

import { HeaderLeadingContext, HeaderSidebarContext, type HeaderSidebarControl } from './HeaderActions';
import { Header } from './Header';
import { NavigationProgress } from './NavigationLink';
import type { WorkshopShellNavigation } from './navigation';
import { WorkshopMobileShell } from './WorkshopMobileShell';
import { useSafeAreaOwner } from './use-embed-mode';

export interface WorkshopShellProps {
  children: ReactNode;
  navigation: WorkshopShellNavigation;
  reportingAvailable: boolean;
  headerAccessory?: ReactNode;
  /** Search control of the current route, supplied by its owner. */
  search?: ReactNode;
  /** Notification entry, supplied by the configured notification owner. */
  notificationAction?: ReactNode;
  mobileMenuItems?: readonly MobileShellMenuItem[];
  mobileMenuBadgeCount?: number;
  /** App-owned Settings sections, after the shared ones. */
  accountSettingsSections?: readonly AccountSettingsSection[];
}

export function WorkshopShell({
  children,
  navigation,
  reportingAvailable,
  headerAccessory,
  search,
  notificationAction,
  mobileMenuItems,
  mobileMenuBadgeCount,
  accountSettingsSections,
}: WorkshopShellProps) {
  const translateCopy = useTranslations(messages);
  const safeAreaOwner = useSafeAreaOwner();
  const { directory, workspace } = navigation;
  const [sidebarOpen, setSidebarOpen] = useSidebarState(true);
  const [leadingTarget, setLeadingTarget] = useState<HTMLDivElement | null>(null);
  const [pageSidebar, setPageSidebar] = useState<HeaderSidebarControl | null>(null);
  const sidebarControl: HeaderSidebarControl | null = pageSidebar ?? (directory ? {
    expanded: sidebarOpen,
    controls: 'workshop-directory-sidebar',
    label: translateCopy('workshopheader.toggleDirectorySidebar'),
    onToggle: () => setSidebarOpen((open) => !open),
  } : null);
  return (
    <DiagnosticsUploadAvailability available={reportingAvailable}>
    <HeaderLeadingContext.Provider value={leadingTarget}>
    <HeaderSidebarContext.Provider value={setPageSidebar}>
    <div className={cn('c-workshop-shell',
      safeAreaOwner === 'host' && 'c-workshop-shell--host-safe-area',
      directory && 'c-workshop-shell--directory',
      workspace && 'c-workshop-shell--workspace',
      !sidebarOpen && 'c-workshop-shell--sidebar-collapsed')}>
      <InPageAnchor className="c-workshop-skip-link" targetId="workshop-main-content">
        {translateCopy("workshopshell.skipToMainContent")}</InPageAnchor>
      <NavigationProgress><WorkshopMobileShell navigation={navigation}
        menuItems={mobileMenuItems} menuBadgeCount={mobileMenuBadgeCount}>
        <Header reportingAvailable={reportingAvailable} navigation={navigation} search={search} notificationAction={notificationAction}
          leadingRef={setLeadingTarget} brandAccessory={headerAccessory}
          accountSettingsSections={accountSettingsSections}
          sidebar={sidebarControl} />
        <main
          className="c-workshop-main"
          id="workshop-main-content"
          tabIndex={-1}
        >
          {children}
        </main>
      </WorkshopMobileShell></NavigationProgress>
    </div>
    </HeaderSidebarContext.Provider>
    </HeaderLeadingContext.Provider>
    </DiagnosticsUploadAvailability>
  );
}
