'use client';

import dynamic from 'next/dynamic';

export const WorkshopPreviewPanelDetailsLazy = dynamic(
  () => import('./WorkshopPreviewPanelDetails').then(
    (module) => module.WorkshopPreviewPanelDetails,
  ),
  {
    loading: () => <p role="status">正在加载预览…</p>,
    ssr: false,
  },
);
