import { createLifetime, type Lifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import type { Picture } from '../art/index';

/** What the decoder is asked: for a picture, or, by its number alone, to give up on one. */
export type Wanted = Readonly<{ id: number }> & Pick<Picture, 'url' | 'width'>;
export type Asked = Wanted | Readonly<{ id: number; url?: never }>;
export type Answer = Readonly<{ id: number }> & (Readonly<{ bitmap: ImageBitmap }> | Readonly<{ failure: string }>);

/** Runs as a worker beside the map: the browser shrinks a picture on the thread that asks for it, which would hold up a frame. */
const life = createLifetime(liveRunner);
const requests = new Map<number, Lifetime>();

const decode = ({ url, width }: Wanted) => Effect.tryPromise(async (signal) => (
  createImageBitmap(await (await fetch(url, { signal })).blob(), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none', ...(width && { resizeWidth: width, resizeQuality: 'medium' }) })
));
const end = (id: number) => {
  requests.get(id)?.close();
  requests.delete(id);
};

life.listen<MessageEvent<Asked>>(globalThis, 'message', ({ data }) => {
  const { id } = data;
  if (data.url === undefined) {
    end(id);
    return;
  }
  const request = life.child();
  requests.set(id, request);
  request.await(decode(data), (outcome) => {
    if (outcome.kind === 'succeeded') globalThis.postMessage({ id, bitmap: outcome.value } satisfies Answer, { transfer: [outcome.value] });
    else globalThis.postMessage({ id, failure: String(outcome.error) } satisfies Answer);
    end(id);
  });
});
