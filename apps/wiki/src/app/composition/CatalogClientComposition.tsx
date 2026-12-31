'use client';

import { useCallback, type ReactNode } from 'react';
import { ApplauseProvider } from '@daoyuan/applause/client/provider';
import type { ApplauseActionButtonComponent } from '@daoyuan/applause/client/ui-dependencies';
import { WikiCatalogDataProvider } from '@/shared/catalog/provider';
import { CharacterActionButton } from '@/features/preferences/CharacterActionButton';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload-availability';
import { useToast } from '@daoyuan/ui/toast';
import { isWikiBrowserReportingAvailable } from '@/platform/observability/browser-reporting';
import { WikiImageAdapterProvider } from '@/platform/image/client';
import { AuthClientComposition } from './AuthClientComposition';
import { SharingClientComposition } from './SharingClientComposition';

const APPLAUSE_ACTION_BUTTON = CharacterActionButton as ApplauseActionButtonComponent;

export function CatalogClientComposition({ children }: { children: ReactNode }) {
  const { showToast } = useToast();
  const showApplauseNotice = useCallback((message: ReactNode) => {
    showToast({ message });
  }, [showToast]);

  return (
    // Failure surfaces below offer the per-failure send only where this deployment reports.
    <DiagnosticsUploadAvailability available={isWikiBrowserReportingAvailable()}>
    <WikiImageAdapterProvider>
      <WikiCatalogDataProvider>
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
      </WikiCatalogDataProvider>
    </WikiImageAdapterProvider>
    </DiagnosticsUploadAvailability>
  );
}
