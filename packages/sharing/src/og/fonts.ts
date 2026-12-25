import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';

export type OgFont = Readonly<{
  name: string;
  data: ArrayBuffer;
  weight: 400 | 700;
  style: 'normal';
}>;

/** The body face, which the font origin serves in both weights. */
export const OG_SANS_FONT = 'Noto Sans SC';
/** The title face. The deployment that draws titles bundles it; without it they set in the body face. */
export const OG_SERIF_FONT = 'Noto Serif SC';

const SANS_WEIGHTS = [400, 700] as const;

function sansFontUrl(origin: string, weight: OgFont['weight']): string {
  return new URL(`/fonts/noto-sans-sc-chinese-simplified-${weight}-normal.woff`, origin).toString();
}

/**
 * The body fonts of one isolate. Only loaded fonts are kept: a fetch in
 * progress belongs to the request that started it, so a later request fetches
 * its own until one has completed, and a failed load is not kept.
 */
export function createOgSansFonts(fontOrigin: () => string) {
  let loaded: readonly OgFont[] | null = null;
  return Effect.fn('sharing.og.load-fonts')(function* (): Effect.fn.Return<readonly OgFont[], unknown> {
    if (loaded) return loaded;
    const origin = fontOrigin();
    const fonts = yield* Effect.forEach(SANS_WEIGHTS, (weight) => Effect.gen(function* () {
      const url = sansFontUrl(origin, weight);
      const response = yield* portStep((signal) => fetch(url, { signal }));
      if (!response.ok) return yield* Effect.fail(new Error(`OG font ${url} answered ${response.status}`));
      return { name: OG_SANS_FONT, data: yield* portStep(() => response.arrayBuffer()), weight, style: 'normal' as const };
    }), { concurrency: 'unbounded' });
    loaded = fonts;
    return fonts;
  });
}
