'use client';

import { usePathname } from 'next/navigation';
import { type ReactNode, useState } from 'react';

import { MobileShellTopBarActions } from '@daoyuan/ui/mobile-shell';
import {
  useWorkshopPreview,
  type WorkshopPreviewContextValue,
} from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import { useWorkshopEmbedMode } from '@/modules/shell/ui/useWorkshopEmbedMode';

import { isWorkshopConfigurationPath } from './presentation';
import { WorkshopPreviewPanelContent } from './WorkshopPreviewPanelContent';
import { WorkshopTavernSnapshotPicker } from './WorkshopTavernSnapshotPicker';

type WorkshopPreviewPanelState = Readonly<{
  expanded: boolean;
  observedPreviewState: WorkshopPreviewContextValue['state'];
}>;

export function WorkshopPreviewPanel() {
  const pathname = usePathname() ?? '';
  const preview = useWorkshopPreview();
  const embedMode = useWorkshopEmbedMode();
  const [panelState, setPanelState] = useState<WorkshopPreviewPanelState>(() => ({
    expanded: preview.state.packageIntentDirection === 'install',
    observedPreviewState: preview.state,
  }));

  if (panelState.observedPreviewState !== preview.state) {
    setPanelState({
      expanded: preview.state.packageIntentDirection === 'install'
        ? true
        : panelState.expanded,
      observedPreviewState: preview.state,
    });
  }

  if (isWorkshopConfigurationPath(pathname)) return null;

  const renderPanel = (applyAction?: ReactNode) => (
    <WorkshopPreviewPanelContent
      applyAction={applyAction}
      expanded={panelState.expanded}
      onExpandedChange={(expanded) => {
        if (expanded) void preview.actions.start();
        setPanelState((current) => ({ ...current, expanded }));
      }}
      preview={preview}
    />
  );

  return embedMode === 'embed' ? (
    <WorkshopTavernSnapshotPicker preview={preview}>
      {({ mobileApplyAction, previewAction }) => (
        <>
          <MobileShellTopBarActions>{mobileApplyAction}</MobileShellTopBarActions>
          {renderPanel(previewAction)}
        </>
      )}
    </WorkshopTavernSnapshotPicker>
  ) : renderPanel();
}
