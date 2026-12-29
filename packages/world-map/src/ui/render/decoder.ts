import { createLifetime, type Lifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import * as Semaphore from 'effect/Semaphore';
import type { Picture } from '../art/index';
import { TILE_PIXELS } from '../art/scroll';
import { asked, type Answer } from './bitmap';

/** Runs as a worker beside the map: the browser shrinks a picture on the thread that asks for it, which would hold up a frame. */
const life = createLifetime(liveRunner);
const requests = new Map<number, Lifetime>();
/** Pixels that may be decoded and wait for the map at once, each of which takes four bytes: as many as the largest sheet has, so that it can come at all. */
const ROOM = 16 * TILE_PIXELS ** 2;
const room = Semaphore.makeUnsafe(ROOM);

/** Loads a picture beside all others, decodes it once there is room and hands it over. It keeps its room until the request is ended. */
const bring = (id: number, { url, width, tall = 1 }: Pick<Picture, 'url' | 'width' | 'tall'>) => Effect.scoped(Effect.gen(function* () {
  const file = yield* Effect.tryPromise(async (signal) => (await fetch(url, { signal })).blob());
  // How high it is shows only once it is decoded. Most are about as high as wide.
  yield* Semaphore.takeScoped(room, Math.min((width ?? TILE_PIXELS) ** 2 * tall, ROOM));
  const bitmap = yield* Effect.tryPromise(() => createImageBitmap(file, { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none', ...(width && { resizeWidth: width, resizeQuality: 'medium' }) }));
  globalThis.postMessage({ id, bitmap } satisfies Answer, { transfer: [bitmap] });
  return yield* Effect.never;
}));
const end = (id: number) => {
  requests.get(id)?.close();
  requests.delete(id);
};

life.listen<MessageEvent<unknown>>(globalThis, 'message', ({ data }) => {
  const message = asked.parse(data);
  const { id } = message;
  if (message.url === undefined) {
    end(id);
    return;
  }
  const request = life.child();
  requests.set(id, request);
  request.await(bring(id, message), (outcome) => {
    if (outcome.kind === 'failed') globalThis.postMessage({ id, failure: String(outcome.error) } satisfies Answer);
    end(id);
  });
});
