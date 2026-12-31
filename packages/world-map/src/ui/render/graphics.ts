import * as Effect from 'effect/Effect';
import type { Graphics } from './device';
import { requestGpu } from './webgpu/request';

/** Opens WebGPU, or WebGL 2 where WebGPU is not to be had. A reader loads only the one that is used. */
export const openGraphics: Graphics = (canvas, life, begin) => {
  const choice = Effect.gen(function* () {
    // A card that cannot be had is no failure: WebGL may still work.
    const gpu = yield* Effect.orElseSucceed(requestGpu, () => undefined);
    if (!gpu) return (yield* Effect.tryPromise(() => import('./webgl/device'))).openWebgl;
    return (yield* Effect.tryPromise(() => import('./webgpu/device'))).openWebgpu(gpu);
  });
  life.await(choice, (outcome) => {
    if (outcome.kind === 'succeeded') outcome.value(canvas, life, begin);
    else begin(undefined, life);
  });
};
