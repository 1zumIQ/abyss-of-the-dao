import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import type { Picture } from '../art/index';
import type { Answer, Asked } from './decoder';

/** Loads and decodes pictures on a thread of their own, as large as they are asked for. */
export function createDecoding(life: Lifetime): (picture: Picture) => Effect.Effect<ImageBitmap, Error> {
  const decoder = life.acquire(() => new Worker(new URL('./decoder.ts', import.meta.url), { type: 'module', name: 'world-map-pictures' }), (worker) => { worker.terminate(); });
  const waiting = new Map<number, (answer: Answer) => void>();
  let last = 0;
  const ask = (asked: Asked) => { decoder.postMessage(asked); };
  life.listen<MessageEvent<Answer>>(decoder, 'message', ({ data }) => {
    const settle = waiting.get(data.id);
    waiting.delete(data.id);
    if (settle) settle(data);
    // Nobody waits for it any more.
    else if ('bitmap' in data) data.bitmap.close();
  });
  return ({ url, width }) => Effect.callback((resume) => {
    const id = last += 1;
    waiting.set(id, (answer) => { resume('bitmap' in answer ? Effect.succeed(answer.bitmap) : Effect.fail(new Error(answer.failure))); });
    ask({ id, url, width });
    return Effect.sync(() => { if (waiting.delete(id)) ask({ id }); });
  });
}
