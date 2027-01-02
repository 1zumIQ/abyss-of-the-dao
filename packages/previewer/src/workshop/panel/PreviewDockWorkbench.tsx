'use client';

import type { ConfigurationSurface } from '@daoyuan/previewer/view-model';
import { ConfigurationWorkbench, type ConfigurationViewRequest } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import type {
  WorkshopPreviewContextValue,
  WorkshopPreviewRepairOutcome,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

import { useConfigurationSession } from './configuration-session';
import { PanelActions } from './PanelActions';

export interface PreviewDockWorkbenchProps {
  preview: WorkshopPreviewContextValue;
  surface: ConfigurationSurface;
  /** What the dock frame's verdict pill or a notification asks to show. */
  viewRequest: ConfigurationViewRequest | null;
  onRepairFeedback(outcome: WorkshopPreviewRepairOutcome): void;
}

/**
 * The configuration workbench inside the directory's Preview dock: the page's browse rail, map and inspector,
 * laid out from the dock's own width. The dock frame draws the verdict and the adjustment actions.
 */
export function PreviewDockWorkbench({ preview, surface, viewRequest, onRepairFeedback }: PreviewDockWorkbenchProps) {
  const session = useConfigurationSession(preview, { busy: false });
  return (
    <ConfigurationWorkbench
      {...session}
      breakpoints="container"
      checksActions={<PanelActions onRepairFeedback={onRepairFeedback} preview={preview} repairOnly />}
      surface={surface}
      viewRequest={viewRequest}
    />
  );
}
