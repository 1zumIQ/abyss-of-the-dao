'use client';

import dynamic from 'next/dynamic';

import type { WorkshopPreviewPanelDetailsProps } from './WorkshopPreviewPanelDetails';

export type WorkshopPreviewPanelDetailsLazyProps = WorkshopPreviewPanelDetailsProps;

export const WorkshopPreviewPanelDetailsLazy = dynamic(
  () => import('./WorkshopPreviewPanelDetails').then(
    (module) => module.WorkshopPreviewPanelDetails,
  ),
  {
    loading: () => <p role="status">正在加载预览…</p>,
    ssr: false,
  },
);
