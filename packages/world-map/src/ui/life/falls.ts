import { FALLS, onFalls } from '../art/falls';
import { under } from '../art/ground';
import { smooth } from '../math';

/** Seconds from the tap. The lower sheet runs out well before the upper one breaks free. */
export const FALL_TIME = { cut: .94, drained: 1.77, release: 3.64, impact: 4.38, clear: 6.16, end: 7.26 } as const;

/** Follow the weight of the water down a little. On a phone keep the spray above the inscription. */
export const FALLS_COURSE = {
  lasts: () => FALL_TIME.end,
  shot: {
    enters: .88, leaves: 1.1,
    view(since: number, aspect: number) {
      const tall = smooth((.93 - aspect) / .32);
      const down = smooth((since - FALL_TIME.release + .46) / 1.68);
      const y = 23 + 31 * tall + down * (33 + 18 * tall);
      const h = 271 + 35 * tall;
      return { bounds: under([onFalls(-157, y - h), onFalls(145, y + h)]), behind: FALLS.place };
    },
  },
} as const;
