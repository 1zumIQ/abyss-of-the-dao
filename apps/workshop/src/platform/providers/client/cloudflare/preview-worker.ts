'use client';

import WorkshopPreviewWorker from
  '@/modules/local-preview/worker/workshop-preview.worker?worker';

/** Vite owns both the Worker asset emission and its browser-safe public URL. */
export function createWorkshopPreviewWorker(): Worker {
  return new WorkshopPreviewWorker({
    name: 'daoyuan-workshop-preview',
  });
}
