import resolverWasmUrl from '@daoyuan/previewer/resolver-wasm-url';

import { createDirectBrowserLocalPreviewSolverKernelV1 } from
  '@daoyuan/previewer/worker/direct-wasm-resolver-kernel';
import {
  attachWorkshopResolverWorker,
  type WorkshopResolverWorkerHost,
} from '@daoyuan/previewer/worker/resolver.worker';

attachWorkshopResolverWorker(
  globalThis as unknown as WorkshopResolverWorkerHost,
  createDirectBrowserLocalPreviewSolverKernelV1({
    wasmModuleUrl: resolverWasmUrl,
  }),
);
