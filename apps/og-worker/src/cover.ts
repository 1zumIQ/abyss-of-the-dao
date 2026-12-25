import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import type { OgCard } from '@daoyuan/sharing/og';

/** Wider than any place a card has for a cover. */
const COVER_WIDTH = 1200;

/**
 * A card whose picture the renderer can draw. A Workshop cover is WebP, which
 * it cannot, so the cover is converted once its card needs drawing; every
 * other picture has a JPEG of its own.
 */
export const drawableCard = Effect.fn('og.cover.convert')(function* (card: OgCard, images: ImagesBinding): Effect.fn.Return<OgCard, unknown> {
  if (card.kind !== 'work' || card.brand !== 'workshop' || card.picture === null) return card;
  const { src, width } = card.picture;
  const response = yield* portStep((signal) => fetch(src, { signal }));
  const body = response.body as ReadableStream<Uint8Array> | null;
  if (!response.ok || body === null) return yield* Effect.fail(new Error(`A release cover answered ${response.status}`));
  const converted = yield* portStep(() => images.input(body)
    .transform({ width: Math.min(COVER_WIDTH, width) })
    .output({ format: 'image/jpeg' }));
  const jpeg = Buffer.from(yield* portStep(() => converted.response().arrayBuffer()));
  return { ...card, picture: { ...card.picture, src: `data:image/jpeg;base64,${jpeg.toString('base64')}` } };
});
