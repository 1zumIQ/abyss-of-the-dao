'use client';

import { publicPathname } from '@daoyuan/i18n/routing';

import { usePathname } from 'next/navigation';
import dynamic from 'next/dynamic';
import { type ReactNode, useEffect, useState } from 'react';

import { MobileShellTopBarActions } from '@daoyuan/ui/mobile-shell';
import {
  useWorkshopPreview,
  type WorkshopPreviewContextValue,
} from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import { useWorkshopEmbedMode } from '@/modules/shell/ui/useWorkshopEmbedMode';

import { isWorkshopConfigurationPath } from './presentation';
import { WorkshopPreviewPanelContent } from './WorkshopPreviewPanelContent';

const WorkshopTavernSnapshotPicker = dynamic(
  () => import('./WorkshopTavernSnapshotPicker').then(
    (module) => module.WorkshopTavernSnapshotPicker,
  ),
  { ssr: false },
);

type WorkshopPreviewPanelState = Readonly<{
  expanded: boolean;
  observedPreviewState: WorkshopPreviewContextValue['state'];
}>;

export function WorkshopPreviewPanel() {
  const pathname = publicPathname(usePathname() ?? '', '/workshop');
  const preview = useWorkshopPreview();
  const embedMode = useWorkshopEmbedMode();
  const isConfiguration = isWorkshopConfigurationPath(pathname);
  const [panelState, setPanelState] = useState<WorkshopPreviewPanelState>(() => ({
    expanded: preview.state.packageIntentDirection === 'install',
    observedPreviewState: preview.state,
  }));

  useEffect(() => {
    // The directory has no file picker to start the session. Never restart a
    // settled session here: start is a mutation and can cancel a prepared apply.
    if (
      embedMode === 'embed'
      && !isConfiguration
      && preview.state.analysis.reason === 'initializing'
    ) void preview.actions.start();
  }, [embedMode, isConfiguration, preview.actions, preview.state.analysis.reason]);

  if (panelState.observedPreviewState !== preview.state) {
    setPanelState({
      expanded: preview.state.packageIntentDirection === 'install'
        ? true
        : panelState.expanded,
      observedPreviewState: preview.state,
    });
  }

  if (isConfiguration) return null;

  const renderPanel = (applyAction?: ReactNode) => (
    <WorkshopPreviewPanelContent
      applyAction={applyAction}
      expanded={panelState.expanded}
      onExpandedChange={(expanded) => {
        if (expanded && preview.state.analysis.reason === 'initializing') {
          void preview.actions.start();
        }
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
