'use client';

import { useCallback, type ReactNode } from 'react';
import {
  ApplauseProvider,
  type ApplauseActionButtonComponent,
} from '@/modules/catalog/applause/client';
import { CharacterActionButton } from '@/modules/catalog/preferences/ui';
import { useToast } from '@/shared/ui';
import { AuthClientComposition } from './AuthClientComposition';
import { GalleryClientComposition } from './GalleryClientComposition';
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
          <GalleryClientComposition>
            {children}
          </GalleryClientComposition>
        </SharingClientComposition>
      </AuthClientComposition>
    </ApplauseProvider>
  );
}
