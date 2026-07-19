import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { WorkshopHistoryTracker } from '@/modules/authoring/ui';
import { WorkshopShell } from '@/modules/shell/ui';

export default function WorkshopLayout({ children }: { children: ReactNode }) {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') notFound();
  return (
    <>
      <WorkshopHistoryTracker />
      <WorkshopShell>{children}</WorkshopShell>
    </>
  );
}
