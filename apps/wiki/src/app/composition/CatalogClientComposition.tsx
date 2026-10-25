'use client';

import { useCallback, type ReactNode } from 'react';
import { ApplauseProvider } from '@daoyuan/applause/client/provider';
import type { ApplauseActionButtonComponent } from '@daoyuan/applause/client/ui-dependencies';
import { WikiCatalogDataProvider } from '@/modules/catalog/client-data/client/provider';
import { CharacterActionButton } from '@/modules/catalog/preferences/ui/CharacterActionButton';
import { useToast } from '@daoyuan/ui/toast';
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
