import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import * as z from 'zod/mini';
import { createDecoding } from '../render/decoding';
import { requestGpu } from '../render/webgpu/request';
import type { Result, Tile } from './contract';
import { renderers, side, tiles } from './inputs';
import { collectSamples, decoded, type Samples, type Send } from './pixels';

const request = z.nullable(z.enum(renderers));
const pictures = {
  '0-0-0': new URL('../art/tiles/0-0-0.avif', import.meta.url).href,
  '0-0--1': new URL('../art/tiles/0-0--1.avif', import.meta.url).href,
} satisfies Record<Tile, string>;
const send: Send = (result) => { globalThis.postMessage(result); };

/** One short-lived worker per explicit run. Test the active API even when a different one is available here. */
globalThis.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
  const api = request.parse(data);
  const life = createLifetime(liveRunner);
  let tile: Tile | undefined;
  let stage: Extract<Result, { kind: 'failure' }>['stage'] = 'device';
  life.await(Effect.gen(function* () {
    // A refused adapter still allows a WebGL check when the live renderer has not replied.
    const gpu = api === 'WebGL 2' ? undefined : yield* Effect.orElseSucceed(requestGpu, () => undefined);
    if (gpu) {
      life.defer(() => { gpu.destroy(); });
      life.listen(gpu, 'uncapturederror', () => { send({ kind: 'failure', tile, stage }); });
    }
    const check = yield* Effect.gen(function* () {
      if (gpu) {
        const { webgpu } = yield* Effect.tryPromise(() => import('./webgpu'));
        return yield* webgpu(gpu, send);
      }
      if (api === 'WebGPU') throw new Error('No WebGPU adapter for the check');
      const gl = new OffscreenCanvas(side, side).getContext('webgl2', { alpha: false, antialias: false, depth: false });
      if (!gl) throw new Error('No WebGL context for the check');
      const { webgl } = yield* Effect.tryPromise(() => import('./webgl'));
      return yield* webgl(gl, send);
    });
    const decode = createDecoding(life);
    const samplesOf = collectSamples(send);
    for (const name of tiles) {
      tile = name;
      stage = 'decoded';
      const sample = samplesOf(name);
      // Continue with the other tile and report the failed stage without leaking URLs.
      const result = yield* Effect.result(decode({ key: name, url: pictures[name], keeping: 'packed' }));
      if (result._tag === 'Failure') {
        send({ kind: 'failure', tile, stage });
        continue;
      }
      const picture = result.success;
      const show: Samples = (step, levels, reference) => {
        sample(step, levels, reference);
        stage = step === 'decoded' ? 'uploaded' : step === 'uploaded' ? 'compressed' : 'sampled';
      };
      show('decoded', [decoded(picture.bitmap)]);
      yield* check(picture.bitmap, name, show).pipe(Effect.ensuring(Effect.sync(picture.giveBack)));
    }
  }), (outcome) => {
    if (outcome.kind === 'failed') send({ kind: 'failure', tile, stage });
    life.close();
    send({ kind: 'done' });
  });
}, { once: true });
