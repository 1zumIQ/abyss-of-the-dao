import { startWorkshopPreviewWorker } from
  '@/modules/local-preview/worker/workshop-preview.worker';

startWorkshopPreviewWorker(() => new Worker(
  new URL(
    './resolver.worker.ts',
    import.meta.url,
  ),
  { name: 'workshop-preview-resolver', type: 'module' },
));
