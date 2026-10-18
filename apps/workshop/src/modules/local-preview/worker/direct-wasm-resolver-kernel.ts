import initialize, {
  solve_json as solveJson,
  type InitOutput,
} from '#resolver-wasm';

import { createJsonLocalPreviewSolverKernelV1 } from '@/modules/local-preview/domain';

let initialization: Promise<InitOutput> | null = null;
let memory: WebAssembly.Memory | null = null;

async function ensureInitialized(): Promise<void> {
  if (initialization) {
    await initialization;
    return;
  }

  const pendingInitialization = initialize().then((output) => {
    memory = output.memory;
    return output;
  });
  initialization = pendingInitialization;
  try {
    await pendingInitialization;
  } catch (error) {
    if (initialization === pendingInitialization) initialization = null;
    throw error;
  }
}

const jsonKernel = createJsonLocalPreviewSolverKernelV1({
  solveJson,
  memoryByteLength: () => memory?.buffer.byteLength ?? null,
});

/**
 * Runs only inside the disposable resolver Worker. Its synchronous WASM call
 * is safe because the owning parent can terminate this entire realm.
 */
export const directBrowserLocalPreviewSolverKernelV1 = Object.freeze({
  async solve(input: Parameters<typeof jsonKernel.solve>[0]) {
    await ensureInitialized();
    return jsonKernel.solve(input);
  },
  memoryByteLength: jsonKernel.memoryByteLength,
});
