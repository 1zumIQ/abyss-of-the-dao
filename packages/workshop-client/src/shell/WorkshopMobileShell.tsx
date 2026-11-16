'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Settings } from 'lucide-react';
import type { Route } from 'next';
import { useMemo, useRef, type ReactNode } from 'react';


import { normalizeAuthReturnToLocation } from '@daoyuan/auth/contracts';
import {
  MobileShell,
  type MobileShellLinkComponentProps,
  type MobileShellMenuItem,
  useMobileShellThemeMenuItem,
} from '@daoyuan/ui/mobile-shell';

import { NavigationLink } from './NavigationLink';
import type { WorkshopShellNavigation } from './navigation';
import { useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';

function WorkshopMobileShellLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <NavigationLink href={href as Route} {...props} />;
}

const noMenuItems: readonly MobileShellMenuItem[] = [];

export function WorkshopMobileShell({
  navigation,
  menuItems = noMenuItems,
  menuBadgeCount,
  children,
}: Readonly<{
  navigation: WorkshopShellNavigation;
  /** Leading menu footer entries supplied by configured capabilities. */
  menuItems?: readonly MobileShellMenuItem[];
  menuBadgeCount?: number;
  children?: ReactNode;
}>) {
  const translateCopy = useTranslations(messages);
  const auth = useWorkshopBrowserAuth();
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const themeMenuItem = useMobileShellThemeMenuItem();

  const menuFooterItems = useMemo<readonly MobileShellMenuItem[]>(() => [
    ...menuItems,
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
  ], [auth, menuItems, themeMenuItem, translateCopy]);

  return (
    <MobileShell
      tabs={navigation.tabs}
      brand={translateCopy("workshopheader.daoyuanWorkshop")}
      brandMarkSrc="/daoyuan-logo.png"
      title={navigation.title}
      scrollToTop
      menuFooterItems={menuFooterItems}
      menuBadgeCount={menuBadgeCount}
      menuTriggerRef={menuTriggerRef}
      linkComponent={WorkshopMobileShellLink}
      navigationLabel={translateCopy("workshopmobileshell.daoyuanWorkshopTabNavigation")}
      appearance="bar"
    >
      {children}
    </MobileShell>
  );
}
