'use client';

import { useMemo, type ReactNode } from 'react';
import { createShareAction } from '@/app/actions/share';
import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';
import { Button } from '@daoyuan/ui/button';
import { useToast } from '@daoyuan/ui/toast';
import {
  SharingClientProvider,
  type SharingClientDependencies,
} from '@daoyuan/sharing/client';

export function SharingClientComposition({ children }: { children: ReactNode }) {
  const { showToast } = useToast();
  const dependencies = useMemo<SharingClientDependencies>(() => ({
    ButtonComponent: Button,
    createShare: createShareAction,
    formatLinkTitle: (title) => formatWikiTitle(title),
    showToast,
  }), [showToast]);

  return (
    <SharingClientProvider dependencies={dependencies}>
      {children}
    </SharingClientProvider>
  );
}
