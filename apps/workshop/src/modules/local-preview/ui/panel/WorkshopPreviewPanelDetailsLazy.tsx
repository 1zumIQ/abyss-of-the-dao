'use client';

import dynamic from 'next/dynamic';

import type {
  WorkshopPreviewContextValue,
  WorkshopPreviewRepairOutcome,
} from '@/modules/local-preview/ui/session';

export interface WorkshopPreviewPanelDetailsLazyProps {
  graphClassName?: string;
  onRepairFeedback(outcome: WorkshopPreviewRepairOutcome): void;
  preview: WorkshopPreviewContextValue;
  showFullPreviewAction: boolean;
  showPreviewActions: boolean;
}

export const WorkshopPreviewPanelDetailsLazy = dynamic(
  () => import('./WorkshopPreviewPanelDetails').then(
    (module) => module.WorkshopPreviewPanelDetails,
  ),
  {
    loading: () => <p role="status">正在加载预览…</p>,
    ssr: false,
  },
);
