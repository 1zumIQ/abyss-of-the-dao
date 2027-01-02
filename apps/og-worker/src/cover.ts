import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';

/** Wider than any place a card has for a picture. */
const COVER_WIDTH = 1200;

/** A picture the renderer can draw. It reads PNG and JPEG; a Workshop cover is WebP, so that one is converted. */
export const loadDrawablePicture = Effect.fn('og.cover.convert')(function* (src: string, images: ImagesBinding) {
  const response = yield* portStep((signal) => fetch(src, { signal }));
  // The image fails with its picture, and the next request asks again.
  if (!response.ok) return yield* Effect.fail(new Error(`A card picture answered ${response.status}`));
  const body = response.body as ReadableStream<Uint8Array> | null;
  if (body === null || /^image\/(?:jpeg|png)\b/u.test(response.headers.get('Content-Type') ?? '')) {
    return yield* portStep(() => response.arrayBuffer());
  }
  const converted = yield* portStep(() => images.input(body)
    .transform({ width: COVER_WIDTH, fit: 'scale-down' })
    .output({ format: 'image/jpeg' }));
  return yield* portStep(() => converted.response().arrayBuffer());
});
