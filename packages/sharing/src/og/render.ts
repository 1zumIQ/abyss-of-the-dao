import 'server-only';

import * as Effect from 'effect/Effect';
import type { ReactElement } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import type { Locale } from '@daoyuan/i18n/core';
import { SHARE_OG_IMAGE_SIZE } from '@daoyuan/sharing/domain';

import type { OgCard } from './card';
import { ogCardElement } from './cards';
import type { OgFont } from './fonts';

/** `@vercel/og`'s image response, which streams one PNG and fails its body when the render does. */
export type OgImageResponse = new (
  element: ReactElement,
  options: { width: number; height: number; fonts: OgFont[]; onEmojiUnavailable?: () => void },
) => Response;

export type OgRendererOptions = Readonly<{
  ImageResponse: OgImageResponse;
  /** The site emblem, as a PNG data URL. */
  logo: string;
  loadFonts: () => Effect.Effect<readonly OgFont[], unknown>;
  /** Reads a card's picture as PNG or JPEG bytes. */
  loadPicture: (src: string) => Effect.Effect<ArrayBuffer, unknown>;
}>;

/** Draws a card to one complete PNG. The bytes are whole or the step fails, so no caller sends half an image. */
export function createOgRenderer({ ImageResponse, logo, loadFonts, loadPicture }: OgRendererOptions) {
  return Effect.fn('sharing.og.render')(function* (card: OgCard, locale: Locale, onEmojiUnavailable?: () => void) {
    const [fonts, picture] = yield* Effect.all([
      loadFonts(),
      'picture' in card && card.picture ? loadPicture(card.picture.src) : Effect.succeed(null),
    ], { concurrency: 'unbounded' });
    return yield* portStep(() => (
      new ImageResponse(ogCardElement(card, locale, { logo, picture }), {
        ...SHARE_OG_IMAGE_SIZE, fonts: [...fonts], onEmojiUnavailable,
      }).arrayBuffer()
    ));
  });
}
