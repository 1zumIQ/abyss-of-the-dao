'use client';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { WorkshopPreviewFailureNotices } from '@/modules/local-preview/ui/session';

import { WorkshopPreviewGraphExplorer } from './WorkshopPreviewGraphExplorer';

export interface WorkshopPreviewPanelDetailsProps {
  preview: WorkshopPreviewContextValue;
}

export function WorkshopPreviewPanelDetails({
  preview,
}: WorkshopPreviewPanelDetailsProps) {
  return (
    <>
      <WorkshopPreviewFailureNotices
        actionError={preview.actionError}
        registry={preview.registry}
      />
      <WorkshopPreviewGraphExplorer compact preview={preview} />
    </>
  );
}
