import { directBrowserLocalPreviewSolverKernelV1 } from
  '@/modules/local-preview/worker/direct-wasm-resolver-kernel';
import {
  attachWorkshopResolverWorker,
  type WorkshopResolverWorkerHost,
} from '@/modules/local-preview/worker/resolver.worker';

attachWorkshopResolverWorker(
  globalThis as unknown as WorkshopResolverWorkerHost,
  directBrowserLocalPreviewSolverKernelV1,
);
