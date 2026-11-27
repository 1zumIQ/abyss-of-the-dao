'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';

import { useMemo } from 'react';

import { ConfigurationWorkbench } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import type {
  WorkshopPreviewContextValue,
  WorkshopPreviewRepairOutcome,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

import { useConfigurationSession } from './configuration-session';
import { PanelActions } from './PanelActions';
import { workshopPreviewHeaderStats } from './presentation';

export interface PreviewDockWorkbenchProps {
  preview: WorkshopPreviewContextValue;
  surface: 'file' | 'tavern';
  /** Each new value opens Checks: the dock frame's verdict pill. */
  checksRequest: number;
  onRepairFeedback(outcome: WorkshopPreviewRepairOutcome): void;
}

/**
 * The configuration workbench inside the directory's Preview dock: the page's browse rail, map and inspector,
 * laid out from the dock's own width. The dock frame draws the verdict and the adjustment actions.
 */
export function PreviewDockWorkbench({ preview, surface, checksRequest, onRepairFeedback }: PreviewDockWorkbenchProps) {
  const t = useTranslations(localPreviewMessages);
  const { card, projection } = preview.state;
  const headerStats = useMemo(
    () => workshopPreviewHeaderStats(card, projection.packages, projection.diff.summary.changedNodes, t),
    [card, projection.packages, projection.diff.summary.changedNodes, t],
  );
  const session = useConfigurationSession(preview, { busy: false, headerStats });
  return (
    <ConfigurationWorkbench
      {...session}
      breakpoints="container"
      checksActions={<PanelActions onRepairFeedback={onRepairFeedback} preview={preview} repairOnly />}
      checksRequest={checksRequest}
      surface={surface}
    />
  );
}
