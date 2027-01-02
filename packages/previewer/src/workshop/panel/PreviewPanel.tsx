'use client';

import dynamic from 'next/dynamic';
import { type ReactNode, useEffect, useState } from 'react';

import type { ConfigurationViewRequest } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import { MobileShellDock } from '@daoyuan/ui/mobile-shell';
import { useMediaQuery } from '@daoyuan/ui/use-media-query';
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

  const [viewRequest, setViewRequest] = useState<ConfigurationViewRequest | null>(null);
  const phone = useMediaQuery('(max-width: 40rem)', false);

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

  const expand = () => {
    if (preview.state.analysis.reason === 'initializing') void preview.actions.start();
    setPanelState((current) => ({ ...current, expanded: true }));
  };

  const renderPanel = (applyAction?: ReactNode) => (
    <PreviewPanelContent
      applyAction={applyAction}
      expanded={panelState.expanded}
      onExpandedChange={(expanded) => {
        if (expanded) expand();
        else {
          // Opened again, the dock starts at its own view.
          setViewRequest(null);
          setPanelState((current) => ({ ...current, expanded }));
        }
      }}
      onViewRequest={setViewRequest}
      preview={preview}
      surface={embedMode === 'embed' ? 'tavern' : 'file'}
      viewRequest={viewRequest}
    />
  );

  return embedMode === 'embed' ? (
    <LazyTavernSnapshotPicker
      // Phones hide the dock, and with it the place to review.
      onReview={phone ? undefined : () => {
        expand();
        setViewRequest({ view: 'adjustments' });
      }}
      preview={preview}
    >
      {({ mobileApplyAction, previewAction }) => (
        <>
          <MobileShellDock>{mobileApplyAction}</MobileShellDock>
          {renderPanel(previewAction)}
        </>
      )}
    </LazyTavernSnapshotPicker>
  ) : renderPanel();
}
