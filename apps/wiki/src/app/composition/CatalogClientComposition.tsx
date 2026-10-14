'use client';

import { useCallback, type ReactNode } from 'react';
import { ApplauseProvider } from '@/modules/catalog/applause/client/ApplauseProvider';
import type { ApplauseActionButtonComponent } from '@/modules/catalog/applause/client/ui-dependencies';
import { WikiCatalogDataProvider } from '@/modules/catalog/client-data/client/provider';
import { CharacterActionButton } from '@/modules/catalog/preferences/ui/CharacterActionButton';
import { useToast } from '@/shared/ui/ToastProvider';
import { AuthClientComposition } from './AuthClientComposition';
import { GalleryClientComposition } from './GalleryClientComposition';
import { SharingClientComposition } from './SharingClientComposition';

const APPLAUSE_ACTION_BUTTON = CharacterActionButton as ApplauseActionButtonComponent;

export function CatalogClientComposition({ children }: { children: ReactNode }) {
  const { showToast } = useToast();
  const showApplauseNotice = useCallback((message: ReactNode) => {
    showToast({ message });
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
