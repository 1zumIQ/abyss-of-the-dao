'use client';

import { useMemo, type ReactNode } from 'react';
import { createShareAction } from '@/app/actions/share';
import { PillButton } from '@/shared/ui/PillButton';
import { useToast } from '@daoyuan/ui/toast';
import {
  SharingClientProvider,
  type SharingClientDependencies,
} from '@/modules/catalog/sharing/client/sharing-client-context';

export function SharingClientComposition({ children }: { children: ReactNode }) {
  const { showToast } = useToast();
  const dependencies = useMemo<SharingClientDependencies>(() => ({
    ButtonComponent: PillButton,
    createShare: createShareAction,
    showToast,
  }), [showToast]);

  return (
    <SharingClientProvider dependencies={dependencies}>
      {children}
    </SharingClientProvider>
  );
}
