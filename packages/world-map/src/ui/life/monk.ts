import { MONK, MONK_SHEET } from '../art/monk';
import { mix, smooth } from '../math';
import type { Press } from './interaction';

/** The tip goes west and a little up the road. The whole desert follows it. */
export const SWEEP = [-.94, .34] as const;
/** CSS pixels a second for a grain nearest the reader. */
export const DUST_SPEED = 430;
export const MONK_TIME = {
  lift: 1.04, glance: 1.65, begin: 2.32, swept: 3.14, wide: 5.94, return: 7.84,
  back: 10.38, bowed: 11.18, end: 12.6,
} as const;

const { lift, glance, begin, swept, wide, back, bowed, end } = MONK_TIME;
const { rest, up, stroke, down } = MONK_SHEET;

/** At work he draws the broom slowly across the paving, then takes a little longer to bring it back. */
export function monkAt(clock: number, since: number | undefined) {
  const beat = clock % 4.8;
  const idle = rest * (beat < 2 ? 1 - smooth(beat / 2) : smooth((beat - 2) / 2.8));
  if (since === undefined) return idle;
  if (since < lift) return mix(idle, rest, smooth(since / lift));
  if (since < begin) return mix(rest, up, smooth((since - lift) / (glance - lift)));
  if (since < back) return mix(up, stroke, smooth((since - begin) / (swept - begin)));
  if (since < bowed) return mix(stroke, down, smooth((since - back) / (bowed - back)));
  return idle * smooth((since - bowed) / (end - bowed));
}

/** How far the local winds have given way to a single stroke. */
export const sweptAt = (since: number | undefined) => since === undefined ? 0
  : smooth((since - begin - .18) / .57) * smooth((MONK_TIME.return + 1.55 - since) / 2);

/** He looks up and sweeps before the eyes of the reader, wherever these are. Then the camera draws back past the westernmost dunes to see the sand go, and is back in time for him to lower his head. */
function view(_since: number, aspect: number) {
  const across = mix(1260, 1440, smooth((aspect - .6) / .9));
  return { bounds: [-2800 - across, -1080, -2800 + across, 730] as const, behind: MONK.place };
}

const MONK_COURSE = { lasts: () => end, shot: { view, times: [swept, wide, MONK_TIME.return, back] } } as const;

/** Three quick knocks. On a touch screen the leaves stir until the next is due. */
export function createKnocks() {
  let knocks = 0;
  let last = -Infinity;
  const lit = (now: number) => knocks > 0 && now - last <= 1050;
  return {
    course: MONK_COURSE,
    taps: true,
    lit,
    interrupt() { knocks = 0; },
    press({ now, since }: Pick<Press, 'now' | 'since'>) {
      if (since !== undefined) return false;
      knocks = lit(now) ? knocks + 1 : 1;
      last = now;
      if (knocks < 3) return false;
      knocks = 0;
      return true;
    },
  };
}
