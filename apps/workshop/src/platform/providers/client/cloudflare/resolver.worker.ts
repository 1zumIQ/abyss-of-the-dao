import resolverWasmUrl from '#resolver-wasm-url';

import { createDirectBrowserLocalPreviewSolverKernelV1 } from
  '@/modules/local-preview/worker/direct-wasm-resolver-kernel';
import {
  attachWorkshopResolverWorker,
  type WorkshopResolverWorkerHost,
} from '@/modules/local-preview/worker/resolver.worker';

attachWorkshopResolverWorker(
  globalThis as unknown as WorkshopResolverWorkerHost,
  createDirectBrowserLocalPreviewSolverKernelV1({
    wasmModuleUrl: resolverWasmUrl,
  }),
);
