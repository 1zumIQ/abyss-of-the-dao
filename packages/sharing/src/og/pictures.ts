import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';

/** The answer that holds a picture; one that is not there fails the image, and the next request asks again. */
export const fetchOgPicture = Effect.fn('sharing.og.fetch-picture')(function* (src: string) {
  const response = yield* portStep((signal) => fetch(src, { signal }));
  if (!response.ok) return yield* Effect.fail(new Error(`A card picture answered ${response.status}`));
  return response;
});

/** A picture's own bytes, for a source that is already a PNG or JPEG. */
export const loadOgPicture = Effect.fn('sharing.og.load-picture')(function* (src: string) {
  const response = yield* fetchOgPicture(src);
  return yield* portStep(() => response.arrayBuffer());
});
