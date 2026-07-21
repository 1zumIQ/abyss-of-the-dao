'use client';

import { usePathname } from 'next/navigation';
import { useState } from 'react';

import {
  useWorkshopPreview,
  type WorkshopPreviewContextValue,
} from '@/modules/local-preview/ui/session';

import { isWorkshopConfigurationPath } from './presentation';
import { WorkshopPreviewPanelContent } from './WorkshopPreviewPanelContent';

type WorkshopPreviewPanelState = Readonly<{
  expanded: boolean;
  observedPreviewState: WorkshopPreviewContextValue['state'];
}>;

export function WorkshopPreviewPanel() {
  const pathname = usePathname() ?? '';
  const preview = useWorkshopPreview();
  const [panelState, setPanelState] = useState<WorkshopPreviewPanelState>(() => ({
    expanded: preview.state.transition === 'intent-updated',
    observedPreviewState: preview.state,
  }));

  if (panelState.observedPreviewState !== preview.state) {
    setPanelState({
      expanded: preview.state.transition === 'intent-updated'
        ? true
        : panelState.expanded,
      observedPreviewState: preview.state,
    });
  }

  if (isWorkshopConfigurationPath(pathname)) return null;

  return (
    <WorkshopPreviewPanelContent
      expanded={panelState.expanded}
      onExpandedChange={(expanded) => {
        setPanelState((current) => ({ ...current, expanded }));
      }}
      preview={preview}
    />
  );
}
