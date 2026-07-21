import initialize, {
  solve_json as solveJson,
  type InitOutput,
} from '#resolver-wasm';

import { createJsonLocalPreviewSolverKernelV1 } from '@/modules/local-preview/domain';

let initialization: Promise<InitOutput> | null = null;
let memory: WebAssembly.Memory | null = null;

async function ensureInitialized(): Promise<void> {
  initialization ??= initialize().then((output) => {
    memory = output.memory;
    return output;
  });
  await initialization;
}

const jsonKernel = createJsonLocalPreviewSolverKernelV1({
  solveJson,
  memoryByteLength: () => memory?.buffer.byteLength ?? null,
});

export const browserLocalPreviewSolverKernelV1 = Object.freeze({
  async solve(input: Parameters<typeof jsonKernel.solve>[0]) {
    await ensureInitialized();
    return jsonKernel.solve(input);
  },
  memoryByteLength: jsonKernel.memoryByteLength,
});
