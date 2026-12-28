import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import type { Picture } from '../art/index';
import { answer, type Answer, type Asked } from './bitmap';

/** Loads and decodes pictures on a thread of their own, as large as they are asked for. Where that thread breaks, or cannot even begin, the pictures it owes fail, and the next one is asked of a new thread. */
export function createDecoding(life: Lifetime): (picture: Picture) => Effect.Effect<ImageBitmap, Error> {
  const waiting = new Map<number, (answer: Answer) => void>();
  let last = 0;
  const begin = () => {
    const run = life.child();
    const worker = run.acquire(() => new Worker(new URL('./decoder.ts', import.meta.url), { type: 'module', name: 'world-map-pictures' }), (made) => { made.terminate(); });
    const broken = (failure: string) => {
      decoder = undefined;
      run.close();
      const owed = [...waiting];
      waiting.clear();
      for (const [id, settle] of owed) settle({ id, failure });
    };
    run.listen<MessageEvent<unknown>>(worker, 'message', ({ data }) => {
      const result = answer.safeParse(data);
      if (!result.success) return broken('Invalid picture reply');
      const reply = result.data;
      const settle = waiting.get(reply.id);
      waiting.delete(reply.id);
      if (settle) settle(reply);
      else if ('bitmap' in reply) reply.bitmap.close();
    });
    run.listen(worker, 'error', () => { broken('The thread that decodes pictures broke'); });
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
