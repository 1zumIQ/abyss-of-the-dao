import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import * as z from 'zod/mini';
import { createDecoding } from '../render/decoding';
import { tryGpu } from '../render/webgpu/request';
import type { CheckReply, Result, Tile } from './contract';
import { renderers, stages, tiles } from './inputs';
import { collectSamples, decoded, type Samples, type Send } from './pixels';

const request = z.nullable(z.enum(renderers));
const pictures = {
  '0-0-0': new URL('../art/tiles/0-0-0.avif', import.meta.url).href,
  '0-0--1': new URL('../art/tiles/0-0--1.avif', import.meta.url).href,
} satisfies Record<Tile, string>;

/** One short-lived worker per explicit run. Test the active API even when a different one is available here. */
globalThis.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
  const api = request.parse(data);
  const life = createLifetime(liveRunner);
  const results: Result[] = [];
  // Publish progress before waiting on the next tile or GPU read. The page can copy partial results.
  const publish = (done: boolean) => {
    globalThis.postMessage({ results, done } satisfies CheckReply);
    results.length = 0;
  };
  const send: Send = (result) => { results.push(result); };
  let tile: Tile | undefined;
  let stage: Extract<Result, { kind: 'failure' }>['stage'] = 'device';
  life.await(Effect.gen(function* () {
    const gpu = api === 'WebGL 2' ? undefined : yield* tryGpu;
    const check = yield* Effect.gen(function* () {
      if (gpu) {
        life.defer(() => { gpu.destroy(); });
        life.listen(gpu, 'uncapturederror', () => { send({ kind: 'failure', tile, stage }); });
        const { webgpu } = yield* Effect.tryPromise(() => import('./webgpu'));
        return yield* webgpu(gpu, send);
      }
      if (api === 'WebGPU') throw new Error('No WebGPU adapter for the check');
      const { webgl } = yield* Effect.tryPromise(() => import('./webgl'));
      return yield* webgl(life, send);
    });
    const decoding = life.child();
    const decode = createDecoding(decoding);
    const samplesOf = collectSamples(send);
    for (const name of tiles) {
      publish(false);
      tile = name;
      stage = stages[0];
      const sample = samplesOf(name);
      // Continue with the other tile and report the failed stage without leaking URLs.
      const result = yield* Effect.result(decode({ key: name, url: pictures[name], keeping: 'packed' }));
      // Once the last bitmap has arrived it belongs to this worker. Stop its decoder before
      // readback so Chrome can finish closing the child before the page terminates the parent.
      if (name === tiles.at(-1)) decoding.close();
      if (result._tag === 'Failure') {
        send({ kind: 'failure', tile, stage });
        continue;
      }
      const picture = result.success;
      const show: Samples = (step, levels, reference) => {
        sample(step, levels, reference);
        stage = stages[stages.indexOf(step) + 1] ?? step;
        if (step === 'decoded' || step === 'uploaded') publish(false);
      };
      yield* Effect.scoped(Effect.gen(function* () {
        yield* Effect.addFinalizer(() => Effect.sync(picture.giveBack));
        show('decoded', [decoded(picture.bitmap)]);
        yield* check(picture.bitmap, name, show);
      }));
    }
  }), (outcome) => {
    if (outcome.kind === 'failed') send({ kind: 'failure', tile, stage });
    life.close();
    publish(true);
  });
}, { once: true });
