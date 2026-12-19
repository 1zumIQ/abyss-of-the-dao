import { acceptWorkshopRegistrySnapshotBytesValue } from '@daoyuan/registry/client/snapshot-bytes';
import { startWorkshopPreviewWorker } from
  '@daoyuan/previewer/workshop/worker/workshop-preview.worker';

startWorkshopPreviewWorker(() => new Worker(new URL('./resolver.worker.ts', import.meta.url), {
  type: 'module',
  name: 'workshop-preview-resolver',
}), acceptWorkshopRegistrySnapshotBytesValue);
