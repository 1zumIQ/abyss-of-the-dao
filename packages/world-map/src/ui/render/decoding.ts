import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import type { Picture } from '../art/index';
import type { Answer, Asked } from './decoder';

/** Loads and decodes pictures on a thread of their own, as large as they are asked for. Where that thread breaks, or cannot even begin, the pictures it owes fail, and the next one is asked of a new thread. */
export function createDecoding(life: Lifetime): (picture: Picture) => Effect.Effect<ImageBitmap, Error> {
  const waiting = new Map<number, (answer: Answer) => void>();
  let last = 0;
  const begin = () => {
    const run = life.child();
    const worker = run.acquire(() => new Worker(new URL('./decoder.ts', import.meta.url), { type: 'module', name: 'world-map-pictures' }), (made) => { made.terminate(); });
    run.listen<MessageEvent<Answer>>(worker, 'message', ({ data }) => {
      const settle = waiting.get(data.id);
      waiting.delete(data.id);
      if (settle) settle(data);
      // Nobody waits for it any more.
      else if ('bitmap' in data) data.bitmap.close();
    });
    run.listen(worker, 'error', () => {
      decoder = undefined;
      run.close();
      const owed = [...waiting];
      waiting.clear();
      for (const [id, settle] of owed) settle({ id, failure: 'The thread that decodes pictures broke' });
    });
    return worker;
  };
  let decoder: Worker | undefined = begin();
  const ask = (asked: Asked) => { (decoder ??= begin()).postMessage(asked); };
  return ({ url, width }) => Effect.callback((resume) => {
    const id = last += 1;
    waiting.set(id, (answer) => { resume('bitmap' in answer ? Effect.succeed(answer.bitmap) : Effect.fail(new Error(answer.failure))); });
    ask({ id, url, width });
    return Effect.sync(() => { if (waiting.delete(id)) ask({ id }); });
  });
}
