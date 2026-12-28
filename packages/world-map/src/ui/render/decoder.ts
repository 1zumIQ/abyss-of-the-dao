import { createLifetime, type Lifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import type { Picture } from '../art/index';
import { asked, type Answer } from './bitmap';

/** Runs as a worker beside the map: the browser shrinks a picture on the thread that asks for it, which would hold up a frame. */
const life = createLifetime(liveRunner);
const requests = new Map<number, Lifetime>();

const decode = ({ url, width }: Pick<Picture, 'url' | 'width'>) => Effect.tryPromise(async (signal) => (
  createImageBitmap(await (await fetch(url, { signal })).blob(), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none', ...(width && { resizeWidth: width, resizeQuality: 'medium' }) })
));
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
  request.await(decode(message), (outcome) => {
    if (outcome.kind === 'succeeded') globalThis.postMessage({ id, bitmap: outcome.value } satisfies Answer, { transfer: [outcome.value] });
    else globalThis.postMessage({ id, failure: String(outcome.error) } satisfies Answer);
    end(id);
  });
});
