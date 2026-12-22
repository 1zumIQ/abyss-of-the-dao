'use client';

import type { ConfigurationSurface } from '@daoyuan/previewer/view-model';
import type { ReactNode } from 'react';

import {
  ConfigurationCommandActions,
  ConfigurationVerdictButton,
  useConfigurationVerdict,
} from '@daoyuan/previewer/ui/components/ConfigurationCommandBar';
import type {
  WorkshopPreviewContextValue,
  WorkshopPreviewRepairOutcome,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

import { hasPreviewCard } from './configuration-session';
import { PanelActions } from './PanelActions';

export interface PreviewDockCommandsProps {
  preview: WorkshopPreviewContextValue;
  surface: ConfigurationSurface;
  /** The verdict shows while the workbench does: it opens the workbench's Checks. */
  expanded: boolean;
  onOpenChecks(): void;
  onRepairFeedback(outcome: WorkshopPreviewRepairOutcome): void;
  /** Tavern's save step, after the adjustment actions as the command bar's page task. */
  applyAction?: ReactNode;
}

/**
 * The configuration command bar's own pieces in the Preview dock's frame: the verdict, then Auto-resolve, Undo with
 * its count and Reset all, then Tavern's save step. They load with the dock, not with the page.
 */
export function PreviewDockCommands({
  preview,
  surface,
  expanded,
  onOpenChecks,
  onRepairFeedback,
  applyAction,
}: PreviewDockCommandsProps) {
  const { projection } = preview.state;
  const verdict = useConfigurationVerdict({
    analysis: preview.state.analysis,
    graph: projection.graph,
    overlay: projection.overlay,
    diff: projection.diff,
    hasCard: hasPreviewCard(preview.state),
    surface,
  });
  return (
    <>
      {expanded ? <ConfigurationVerdictButton onOpenChecks={onOpenChecks} verdict={verdict} /> : null}
      <ConfigurationCommandActions
        actions={<PanelActions bare onRepairFeedback={onRepairFeedback} preview={preview} />}
        task={applyAction}
      />
    </>
  );
}
