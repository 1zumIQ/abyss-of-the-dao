'use client';

import { useCallback, type ReactNode } from 'react';
import {
  ApplauseProvider, type ApplauseActionButtonComponent, } from '@/modules/catalog/applause/client';
import { WikiCatalogDataProvider } from '@/modules/catalog/client-data/client';
import { CharacterActionButton } from '@/modules/catalog/preferences/ui/CharacterActionButton';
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
    <WikiCatalogDataProvider>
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
    </WikiCatalogDataProvider>
  );
}
