'use client';

import { useCallback, type ReactNode } from 'react';
import {
  ApplauseProvider,
  type ApplauseActionButtonComponent,
} from '@/modules/catalog/applause/client';
import { CharacterActionButton } from '@/components/CharacterActionButton';
import { useToast } from '@/components/ToastProvider';
import { AuthClientComposition } from './AuthClientComposition';
import { SharingClientComposition } from './SharingClientComposition';

const APPLAUSE_ACTION_BUTTON = CharacterActionButton as ApplauseActionButtonComponent;

export function CatalogClientComposition({ children }: { children: ReactNode }) {
  const { showToast } = useToast();
  const showApplauseNotice = useCallback((message: string) => {
    showToast(message);
  }, [showToast]);

  return (
    <ApplauseProvider
      ActionButton={APPLAUSE_ACTION_BUTTON}
      onNotice={showApplauseNotice}
    >
      <AuthClientComposition>
        <SharingClientComposition>
          {children}
        </SharingClientComposition>
      </AuthClientComposition>
    </ApplauseProvider>
  );
}
