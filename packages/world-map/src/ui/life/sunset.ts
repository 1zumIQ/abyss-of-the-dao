import { under } from '../art/ground';
import { SUNSET, sunsetSpot } from '../art/sunset';
import { mix, smooth } from '../math';

/** Seconds after the press. The ice lights first, then the snow. Its glints linger after the upper rim has gone. */
export const SUNSET_TIME = { thaw: .85, kindle: 2.65, sink: 6.95, cold: 8.85, end: 10.55 } as const;

export const SUNSET_COURSE = {
  lasts: () => SUNSET_TIME.end,
  shot: {
    enters: 1.65, leaves: 1.95,
    view(since: number, aspect: number) {
      // See both ridges in the first light. Follow the last crescent down to the water, then let the bay open out again.
      const { sink, cold } = SUNSET_TIME;
      const close = smooth((since - 1.8) / 4.15) * smooth((cold - since) / (cold - sink));
      const tall = smooth((1.45 - aspect) / .94);
      const [east, down] = SUNSET.sun;
      const x = east - 12 * close;
      const y = down - 7 + 26 * close;
      const w = mix(590 - 327 * tall, 419 - 200 * tall, close);
      const h = mix(363, 269, close);
      return { bounds: under([sunsetSpot(x - w, y - h), sunsetSpot(x + w, y + h)]) };
    },
  },
} as const;
