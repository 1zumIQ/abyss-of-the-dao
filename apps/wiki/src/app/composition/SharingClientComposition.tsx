'use client';

import { useMemo, type ReactNode } from 'react';
import { createShareAction } from '@/app/actions/share';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { reportWikiClientFailure } from '@daoyuan/wiki-observability/client';
import { writesWorkshopShares } from '@daoyuan/sharing/domain';
import { useToast } from '@daoyuan/ui/toast';
import {
  SharingClientProvider,
  type SharingClientDependencies,
} from '@daoyuan/sharing/client';

export function SharingClientComposition({ children }: { children: ReactNode }) {
  const { showToast } = useToast();
  const dependencies = useMemo<SharingClientDependencies>(() => ({
    createShare: createShareAction,
    writesWorkshopShares: writesWorkshopShares(process.env.NEXT_PUBLIC_DAOYUAN_WIKI_ENVIRONMENT),
    reportFailure: (error) => { reportWikiClientFailure(error, { operation: 'share_create' }); },
    formatLinkTitle: (title) => formatWikiTitle(title),
    showToast,
  }), [showToast]);

  return (
    <SharingClientProvider dependencies={dependencies}>
      {children}
    </SharingClientProvider>
  );
}
