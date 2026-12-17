'use client';

/** Resolve inside Workshop so the Wiki dev server never transforms a proxied ?worker import. */
export function createWorkshopPreviewWorker(): Worker {
  return new Worker(new URL('./workshop-preview.worker.ts', import.meta.url), {
    type: 'module',
    name: 'daoyuan-workshop-preview',
  });
}
