import type { ReactNode } from 'react';

import { WorkshopFooter } from './WorkshopFooter';
import { WorkshopHeader } from './WorkshopHeader';

export interface WorkshopShellProps {
  children: ReactNode;
}

export function WorkshopShell({ children }: WorkshopShellProps) {
  return (
    <div className="c-workshop-shell">
      <WorkshopHeader />
      <main className="c-workshop-main">{children}</main>
      <WorkshopFooter />
    </div>
  );
}
