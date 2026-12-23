import { acceptWorkshopRegistrySnapshotBytesValue } from '@daoyuan/registry/client/snapshot-bytes';
import { recordWorkshopPreviewWorkerFailure } from '@daoyuan/previewer/worker/failure-reporter';
import { attachWorkshopPreviewWorker, type WorkshopPreviewWorkerHost } from '@daoyuan/previewer/worker/runtime';
import { createDirectBrowserLocalPreviewSolverKernelV1 } from '@daoyuan/previewer/worker/direct-wasm-resolver-kernel';
import { capturedCreatorOriginals, previewInputSchema } from '@daoyuan/tavern-runtime/testing/install-input';

export function startInstallPreview(wasmModuleUrl: string) {
  self.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
    const input = previewInputSchema.parse(data);
    const originals = input && capturedCreatorOriginals(input.target, () => input.original);
    attachWorkshopPreviewWorker(self as unknown as WorkshopPreviewWorkerHost, {
      resolverKernel: createDirectBrowserLocalPreviewSolverKernelV1({ wasmModuleUrl }),
      readCoreOriginals: async card => {
        const load = await originals?.load(card);
        return load?.status === 'loaded' ? load.originals : new Map();
      },
      reportFailure: recordWorkshopPreviewWorkerFailure,
      acceptRegistrySnapshotBytes: acceptWorkshopRegistrySnapshotBytesValue,
    });
  }, { once: true });
}
