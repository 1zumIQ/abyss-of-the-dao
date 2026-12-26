import * as Effect from 'effect/Effect';

/** The ways of reading packed pictures. Every card that WebGPU runs on has the first or both others. */
const PACKED = ['texture-compression-bc', 'texture-compression-astc', 'texture-compression-etc2'] as const satisfies GPUFeatureName[];

/** Asks for a graphics card that WebGPU can use. There is none where the browser lacks WebGPU or what brings a film into it, has no driver for it, or offers the processor in its place. */
export const requestGpu = Effect.tryPromise(async (): Promise<GPUDevice | undefined> => {
  if (!('gpu' in navigator)) return undefined;
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter || adapter.info?.isFallbackAdapter) return undefined;
  const gpu = await adapter.requestDevice({ requiredFeatures: PACKED.filter((feature) => adapter.features.has(feature)) });
  return 'importExternalTexture' in gpu ? gpu : undefined;
});
