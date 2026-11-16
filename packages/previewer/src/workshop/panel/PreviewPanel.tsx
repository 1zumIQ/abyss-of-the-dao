'use client';

import { publicPathname } from '@daoyuan/i18n/routing';

import { usePathname } from 'next/navigation';
import dynamic from 'next/dynamic';
import { type ReactNode, useEffect, useState } from 'react';

import { MobileShellDock } from '@daoyuan/ui/mobile-shell';
import {
  useWorkshopPreview,
  type WorkshopPreviewContextValue,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { useEmbedMode } from '@daoyuan/workshop-client/shell/use-embed-mode';

import { isWorkshopConfigurationPath } from './presentation';
import { PreviewPanelContent } from './PreviewPanelContent';

const LazyTavernSnapshotPicker = dynamic(
  () => import('./TavernSnapshotPicker').then(
    (module) => module.TavernSnapshotPicker,
  ),
  { ssr: false },
);

type PanelState = Readonly<{
  expanded: boolean;
  observedPreviewState: WorkshopPreviewContextValue['state'];
}>;

export function PreviewPanel() {
  const pathname = publicPathname(usePathname() ?? '', '/workshop');
  const preview = useWorkshopPreview();
  const embedMode = useEmbedMode();
  const isConfiguration = isWorkshopConfigurationPath(pathname);
  const [panelState, setPanelState] = useState<PanelState>(() => ({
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
    <PreviewPanelContent
      applyAction={applyAction}
      expanded={panelState.expanded}
      onExpandedChange={(expanded) => {
        if (expanded && preview.state.analysis.reason === 'initializing') {
          void preview.actions.start();
        }
        setPanelState((current) => ({ ...current, expanded }));
      }}
      preview={preview}
      surface={embedMode === 'embed' ? 'tavern' : 'file'}
    />
  );

  return embedMode === 'embed' ? (
    <LazyTavernSnapshotPicker preview={preview}>
      {({ mobileApplyAction, previewAction }) => (
        <>
          <MobileShellDock>{mobileApplyAction}</MobileShellDock>
          {renderPanel(previewAction)}
        </>
      )}
    </LazyTavernSnapshotPicker>
  ) : renderPanel();
}
