import { acceptWorkshopRegistrySnapshotBytesValue } from '@daoyuan/registry/client';
import ResolverWorker from
  './resolver.worker?worker';
import { startWorkshopPreviewWorker } from
  '@daoyuan/previewer/workshop/worker/workshop-preview.worker';

startWorkshopPreviewWorker(() => new ResolverWorker({
  name: 'workshop-preview-resolver',
}), acceptWorkshopRegistrySnapshotBytesValue);
