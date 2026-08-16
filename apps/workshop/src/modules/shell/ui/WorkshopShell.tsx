'use client';

import type { ReactNode } from 'react';

import { WorkshopHeader } from './WorkshopHeader';
import { WorkshopMobileShell } from './WorkshopMobileShell';

export interface WorkshopShellProps {
  children: ReactNode;
  headerAccessory?: ReactNode;
}

export function WorkshopShell({
  children,
  headerAccessory,
}: WorkshopShellProps) {
  return (
    <div className="c-workshop-shell">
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
