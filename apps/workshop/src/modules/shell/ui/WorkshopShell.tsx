'use client';

import { publicPathname } from '@daoyuan/i18n/routing';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/ui/messages';


import { useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { cn } from '@daoyuan/ui/cn';
import { useSidebarState } from '@daoyuan/ui/sidebar-state';

import { HeaderLeadingContext } from './HeaderActions';
import { Header } from './Header';
import { NavigationProgress } from './NavigationLink';
import { WorkshopMobileShell } from './WorkshopMobileShell';
import { useSafeAreaOwner } from './use-embed-mode';

export interface WorkshopShellProps {
  children: ReactNode;
  headerAccessory?: ReactNode;
}

export function WorkshopShell({
  children,
  headerAccessory,
}: WorkshopShellProps) {
  const translateCopy = useTranslations(messages);
  const safeAreaOwner = useSafeAreaOwner();
  const pathname = publicPathname(usePathname() ?? '', '/workshop');
  const directory = pathname === '/workshop' || pathname.startsWith('/workshop/publishers/');
  const workspace = ['/workshop/configurations', '/workshop/drafts', '/workshop/review']
    .some((root) => pathname === root || pathname.startsWith(`${root}/`));
  const [sidebarOpen, setSidebarOpen] = useSidebarState(true);
  const [leadingTarget, setLeadingTarget] = useState<HTMLDivElement | null>(null);
  return (
    <HeaderLeadingContext.Provider value={leadingTarget}>
    <div className={cn('c-workshop-shell',
      safeAreaOwner === 'host' && 'c-workshop-shell--host-safe-area',
      directory && 'c-workshop-shell--directory',
      workspace && 'c-workshop-shell--workspace',
      !sidebarOpen && 'c-workshop-shell--sidebar-collapsed')}>
      <a className="c-workshop-skip-link" href="#workshop-main-content">
        {translateCopy("workshopshell.skipToMainContent")}</a>
      <NavigationProgress><WorkshopMobileShell>
        <Header leadingRef={setLeadingTarget} brandAccessory={headerAccessory}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={directory ? () => setSidebarOpen((open) => !open) : undefined} />
        <main
          className="c-workshop-main"
          id="workshop-main-content"
          tabIndex={-1}
        >
          {children}
        </main>
      </WorkshopMobileShell></NavigationProgress>
    </div>
    </HeaderLeadingContext.Provider>
  );
}
