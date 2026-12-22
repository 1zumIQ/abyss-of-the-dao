import initialize, {
  solve_json as solveJson,
  type InitOutput,
} from '@daoyuan/previewer/resolver-wasm';

import {
  asLocalPreviewSolverFailureError,
  createJsonLocalPreviewSolverKernelV1,
  type LocalPreviewSolverKernelV1,
} from '@daoyuan/previewer/domain/resolver/kernel';

/**
 * Runs only inside the disposable resolver Worker. Its synchronous WASM call
 * is safe because the owning parent can terminate this entire realm.
 */
export function createDirectBrowserLocalPreviewSolverKernelV1(
  options: Readonly<{ wasmModuleUrl?: string }> = {},
): LocalPreviewSolverKernelV1 {
  let initialization: Promise<InitOutput> | null = null;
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
    );
    initialization = pendingInitialization;
    try {
      await pendingInitialization;
    } catch (error) {
      if (initialization === pendingInitialization) initialization = null;
      throw asLocalPreviewSolverFailureError(error, 'wasm-initialization');
    }
  };
  const jsonKernel = createJsonLocalPreviewSolverKernelV1({ solveJson });

  return Object.freeze({
    async solve(input: Parameters<typeof jsonKernel.solve>[0]) {
      await ensureInitialized();
      return jsonKernel.solve(input);
    },
  });
}
