'use client';

import dynamic from 'next/dynamic';
import { type ReactNode, useEffect, useState } from 'react';

import { MobileShellDock } from '@daoyuan/ui/mobile-shell';
import {
  useWorkshopPreview,
  useWorkshopPreviewDockMemory,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { useEmbedMode } from '@daoyuan/workshop-client/shell/use-embed-mode';

import { PreviewPanelContent } from './PreviewPanelContent';

const LazyTavernSnapshotPicker = dynamic(
  () => import('./TavernSnapshotPicker').then(
    (module) => module.TavernSnapshotPicker,
  ),
  { ssr: false },
);

export function PreviewPanel() {
  const preview = useWorkshopPreview();
  const embedMode = useEmbedMode();
  const memory = useWorkshopPreviewDockMemory();
  const [panelState, setPanelState] = useState(() => memory?.last ?? {
    expanded: preview.state.packageIntentDirection === 'install',
    observedPreviewState: preview.state,
  });

  useEffect(() => {
    if (memory) memory.last = panelState;
  }, [memory, panelState]);

  useEffect(() => {
    // The directory has no file picker to start the session. Never restart a
    // settled session here: start is a mutation and can cancel a prepared apply.
    if (
      embedMode === 'embed'
      && preview.state.analysis.reason === 'initializing'
    ) void preview.actions.start();
  }, [embedMode, preview.actions, preview.state.analysis.reason]);

  if (panelState.observedPreviewState !== preview.state) {
    setPanelState({
      expanded: preview.state.packageIntentDirection === 'install'
        ? true
        : panelState.expanded,
      observedPreviewState: preview.state,
    });
  }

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
