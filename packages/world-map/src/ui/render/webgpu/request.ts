import * as Effect from 'effect/Effect';

/** Asks for a graphics card that WebGPU can use. There is none where the browser lacks WebGPU, or where it has no driver for it. */
export const requestGpu = Effect.tryPromise(async (): Promise<GPUDevice | undefined> => {
  if (!('gpu' in navigator)) return undefined;
  const adapter = await navigator.gpu.requestAdapter();
  return adapter?.requestDevice();
});
