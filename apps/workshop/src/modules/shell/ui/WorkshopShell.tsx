'use client';

import type { ReactNode } from 'react';

import { WorkshopHeader } from './WorkshopHeader';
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
  const safeAreaOwner = useWorkshopSafeAreaOwner();
  return (
    <div className={safeAreaOwner === 'host'
      ? 'c-workshop-shell c-workshop-shell--host-safe-area'
      : 'c-workshop-shell'}>
      <a className="c-workshop-skip-link" href="#workshop-main-content">
        跳到主要内容
      </a>
      <WorkshopMobileShell>
        <WorkshopHeader brandAccessory={headerAccessory} />
        <main
          className="c-workshop-main"
          id="workshop-main-content"
          tabIndex={-1}
        >
          {children}
        </main>
      </WorkshopMobileShell>
    </div>
  );
}
