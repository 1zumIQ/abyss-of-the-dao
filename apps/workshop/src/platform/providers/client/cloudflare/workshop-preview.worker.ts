import ResolverWorker from
  './resolver.worker?worker';
import { startWorkshopPreviewWorker } from
  '@/modules/local-preview/worker/workshop-preview.worker';

startWorkshopPreviewWorker(() => new ResolverWorker({
  name: 'workshop-preview-resolver',
}));
