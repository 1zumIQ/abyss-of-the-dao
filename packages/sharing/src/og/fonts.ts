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
 * Each weight becomes reusable as soon as its bytes arrive. A request may
 * stall or fail on the other weight. Never share a request's pending I/O.
 */
export function createOgSansFonts(fontOrigin: () => string) {
  const loaded: (OgFont | undefined)[] = SANS_WEIGHTS.map(() => undefined);
  return Effect.fn('sharing.og.load-fonts')(function* (): Effect.fn.Return<readonly OgFont[], unknown> {
    if (loaded.every((font) => font !== undefined)) return loaded;
    const origin = fontOrigin();
    return yield* Effect.forEach(SANS_WEIGHTS, (weight, index) => Effect.gen(function* () {
      const cached = loaded[index];
      if (cached) return cached;
      const url = sansFontUrl(origin, weight);
      const response = yield* portStep((signal) => fetch(url, { signal }));
      if (!response.ok) return yield* Effect.fail(new Error(`OG font ${url} answered ${response.status}`));
      const data = yield* portStep(() => response.arrayBuffer());
      return loaded[index] ??= { name: OG_SANS_FONT, data, weight, style: 'normal' as const };
    }), { concurrency: 'unbounded' });
  });
}
