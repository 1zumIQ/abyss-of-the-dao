import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import type { Picture } from '../art/index';
import { answer, type Answer, type Asked } from './bitmap';

/** A decoded picture. The thread that made it holds others back until it is given back. */
export type Decoded = Readonly<{ bitmap: ImageBitmap; giveBack(): void }>;

/** Loads and decodes pictures on a thread of their own, as large as they are asked for. Where that thread breaks, or cannot even begin, the pictures it owes fail, and the next one is asked of a new thread. */
export function createDecoding(life: Lifetime): (picture: Picture) => Effect.Effect<Decoded, Error> {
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
  // A transferred bitmap can outlive the decoder that handed it over.
  life.defer(() => { decoder = undefined; });
  const end = (id: number) => { decoder?.postMessage({ id } satisfies Asked); };
  return ({ url, width, tall }) => Effect.callback((resume) => {
    const id = last += 1;
    waiting.set(id, (answer) => {
      if ('failure' in answer) resume(Effect.fail(new Error(answer.failure)));
      else resume(Effect.succeed({ bitmap: answer.bitmap, giveBack() { answer.bitmap.close(); end(id); } }));
    });
    (decoder ??= begin()).postMessage({ id, url, width, tall } satisfies Asked);
    return Effect.sync(() => { if (waiting.delete(id)) end(id); });
  });
}
