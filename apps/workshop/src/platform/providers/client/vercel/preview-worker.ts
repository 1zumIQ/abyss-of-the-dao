'use client';

/** Next statically recognizes this exact URL form and emits the Worker asset. */
export function createWorkshopPreviewWorker(): Worker {
  return new Worker(
    new URL(
      './workshop-preview.worker.ts',
      import.meta.url,
    ),
    { name: 'daoyuan-workshop-preview', type: 'module' },
  );
}
