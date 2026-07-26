import type { ReactNode } from 'react';

import { WorkshopHeader } from './WorkshopHeader';
import { WorkshopMobileShell } from './WorkshopMobileShell';

export interface WorkshopShellProps {
  children: ReactNode;
}

export function WorkshopShell({ children }: WorkshopShellProps) {
  return (
    <div className="c-workshop-shell">
      <WorkshopHeader />
      <WorkshopMobileShell>
        <main className="c-workshop-main">{children}</main>
      </WorkshopMobileShell>
    </div>
  );
}
