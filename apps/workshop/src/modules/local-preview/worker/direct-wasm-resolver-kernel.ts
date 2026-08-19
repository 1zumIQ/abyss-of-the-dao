import initialize, {
  solve_json as solveJson,
  type InitOutput,
} from '#resolver-wasm';

import {
  asLocalPreviewSolverFailureError,
  createJsonLocalPreviewSolverKernelV1,
  type LocalPreviewSolverKernelV1,
} from '@/modules/local-preview/domain/resolver/kernel';

/**
 * Runs only inside the disposable resolver Worker. Its synchronous WASM call
 * is safe because the owning parent can terminate this entire realm.
 */
export function createDirectBrowserLocalPreviewSolverKernelV1(
  options: Readonly<{ wasmModuleUrl?: string }> = {},
): LocalPreviewSolverKernelV1 {
  let initialization: Promise<InitOutput> | null = null;
  let memory: WebAssembly.Memory | null = null;
  const ensureInitialized = async (): Promise<void> => {
    if (initialization) {
      try {
        await initialization;
      } catch (error) {
        throw asLocalPreviewSolverFailureError(error, 'wasm-initialization');
      }
      return;
    }

    const pendingInitialization = initialize(
      options.wasmModuleUrl === undefined
        ? undefined
        : { module_or_path: options.wasmModuleUrl },
    ).then((output) => {
      memory = output.memory;
      return output;
    });
    initialization = pendingInitialization;
    try {
      await pendingInitialization;
    } catch (error) {
      if (initialization === pendingInitialization) initialization = null;
      throw asLocalPreviewSolverFailureError(error, 'wasm-initialization');
    }
  };
  const jsonKernel = createJsonLocalPreviewSolverKernelV1({
    solveJson,
    memoryByteLength: () => memory?.buffer.byteLength ?? null,
  });

  return Object.freeze({
    async solve(input: Parameters<typeof jsonKernel.solve>[0]) {
      await ensureInitialized();
      return jsonKernel.solve(input);
    },
    memoryByteLength: jsonKernel.memoryByteLength,
  });
}

export const directBrowserLocalPreviewSolverKernelV1 =
  createDirectBrowserLocalPreviewSolverKernelV1();
