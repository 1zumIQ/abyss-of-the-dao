'use client';

import { useMemo, type ReactNode } from 'react';
import { createShareAction } from '@/app/actions/share';
import { Button } from '@daoyuan/ui/button';
import { useToast } from '@/shared/ui';
import {
  SharingClientProvider,
  type SharingClientDependencies,
} from '@/modules/catalog/sharing/client';

export function SharingClientComposition({ children }: { children: ReactNode }) {
  const { showToast } = useToast();
  const dependencies = useMemo<SharingClientDependencies>(() => ({
    ButtonComponent: Button,
    createShare: createShareAction,
    showToast,
  }), [showToast]);

  return (
    <SharingClientProvider dependencies={dependencies}>
      {children}
    </SharingClientProvider>
  );
}
