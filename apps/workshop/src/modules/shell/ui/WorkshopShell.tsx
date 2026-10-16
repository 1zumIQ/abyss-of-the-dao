'use client';

import { publicPathname } from '@daoyuan/i18n/routing';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/ui/messages';


import { useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { cn } from '@daoyuan/ui/cn';
import { useSidebarState } from '@daoyuan/ui/sidebar-state';

import { WorkshopHeaderLeadingContext } from './WorkshopHeaderActions';
import { WorkshopNoticeRegion } from './WorkshopNotice';
import { WorkshopHeader } from './WorkshopHeader';
import { WorkshopNavigationProgress } from './WorkshopNavigationLink';
import { WorkshopMobileShell } from './WorkshopMobileShell';
import { useWorkshopSafeAreaOwner } from './useWorkshopEmbedMode';

export interface WorkshopShellProps {
  children: ReactNode;
  headerAccessory?: ReactNode;
}

export function WorkshopShell({
  children,
  headerAccessory,
}: WorkshopShellProps) {
  const translateCopy = useTranslations(messages);
  const safeAreaOwner = useWorkshopSafeAreaOwner();
  const pathname = publicPathname(usePathname() ?? '', '/workshop');
  const directory = pathname === '/workshop' || pathname.startsWith('/workshop/publishers/');
  const workspace = ['/workshop/configurations', '/workshop/drafts', '/workshop/review']
    .some((root) => pathname === root || pathname.startsWith(`${root}/`));
  const [sidebarOpen, setSidebarOpen] = useSidebarState(true);
  const [leadingTarget, setLeadingTarget] = useState<HTMLDivElement | null>(null);
  return (
    <WorkshopHeaderLeadingContext.Provider value={leadingTarget}>
    <div className={cn('c-workshop-shell',
      safeAreaOwner === 'host' && 'c-workshop-shell--host-safe-area',
      directory && 'c-workshop-shell--directory',
      workspace && 'c-workshop-shell--workspace',
      !sidebarOpen && 'c-workshop-shell--sidebar-collapsed')}>
      <WorkshopNoticeRegion>
      <a className="c-workshop-skip-link" href="#workshop-main-content">
        {translateCopy("workshopshell.skipToMainContent")}</a>
      <WorkshopNavigationProgress><WorkshopMobileShell>
        <WorkshopHeader leadingRef={setLeadingTarget} brandAccessory={headerAccessory}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={directory ? () => setSidebarOpen((open) => !open) : undefined} />
        <main
          className="c-workshop-main"
          id="workshop-main-content"
          tabIndex={-1}
        >
          {children}
        </main>
      </WorkshopMobileShell></WorkshopNavigationProgress>
      </WorkshopNoticeRegion>
    </div>
    </WorkshopHeaderLeadingContext.Provider>
  );
}
