import type { Point } from '@daoyuan/world-map/atlas';
import { GHOST_SHEET, type GHOSTS } from '../art/ghosts';
import { mix, smooth, TURN } from '../math';
import { alongCurve, lengthOf, samplesOf } from './living';

type Pose = typeof GHOST_SHEET.rows[number];
type Ghost = Readonly<{ at: Point; size: number; pose: Pose; step: number; shown: number }>;

/** Distance behind the red scarf before it turns, dress and stature. */
const WALKERS = [
  [9.7, 'hat', 1.06], [15.1, 'hood', .94], [20.2, 'veil', 1.08], [26.2, 'hat', .91], [31.6, 'hood', 1.03],
] as const;
const [SPACING, PERIOD] = [38.6, 18];
const PACE = SPACING / PERIOD;
/** The scarf checks, turns, dashes upstream, skids to a stop and straightens its collar. */
const [CHECK, RUN, STOP, CALM] = [3.2, 4.45, 7.3, 8.8];
const STEPS = GHOST_SHEET.steps;

/** A walk or run wraps at a full stride. A gesture stops on the final drawing. */
function scarfAt(time: number, beat: number, turn: number, stride: number, settle: number): Pick<Ghost, 'pose' | 'step'> {
  if (time < CHECK || time >= CALM) return { pose: 'scarf', step: STEPS * (beat % 1) };
  if (time < RUN) return { pose: 'startle', step: (STEPS - 1) * turn };
  if (time < STOP) return { pose: 'run', step: STEPS * stride };
  return { pose: 'stop', step: (STEPS - 1) * settle };
}

/** A procession passes every PERIOD seconds. The last of one is the first of the next: the scarf gives
 * back exactly one procession's worth of ground, so it stays in sight even as the others come and go. */
export function ghostsOf({ way, height }: typeof GHOSTS) {
  const bank = samplesOf({ form: 'curve', points: way });
  const length = lengthOf(bank);
  const from = (length + SPACING - PACE * (STOP - CHECK)) / 2;
  const to = length - from;

  return (age: number) => {
    const time = age % PERIOD;
    const front = from + (time - CHECK) * PACE;
    const turn = smooth((time - CHECK) / (RUN - CHECK));
    const run = smooth((time - RUN) / (STOP - RUN));
    const settle = smooth((time - STOP) / (CALM - STOP));
    const rushing = smooth((turn - .45) / .55) * (1 - smooth(settle / .7));
    // Stop short, then overrun the last place by a step.
    const gone = time < CHECK ? front : time < RUN ? from + .45 * smooth((time - CHECK) / .38)
      : time < STOP ? mix(from + .45, to - 1.5, run) : front - SPACING - 1.5 * (1 - settle);

    const ghosts = WALKERS.map<Ghost>(([behind, dress, stature]) => {
      // At the bend a walker fades away and another takes its place one group upstream.
      const offset = front - behind - length / 2;
      const wrapped = offset - Math.round(offset / SPACING) * SPACING;
      const distance = length / 2 + wrapped;
      const shown = smooth((SPACING / 2 - Math.abs(wrapped)) / 5);
      const [east, north] = alongCurve(bank, distance / length);
      const beat = (distance / (3.8 + stature * .5) + behind) % 1;
      // Recoil just before the scarf passes, then look after it a little longer.
      const gap = gone - distance;
      const aside = rushing * smooth((6.9 - gap) / 6) * smooth((gap + 9) / 8);
      return {
        at: [east - .65 * aside, north + 2.2 * aside + .19 * Math.sin(2 * TURN * beat)],
        size: height * stature * (1 - .07 * aside), shown: .81 * shown,
        pose: aside > 0 ? `${dress}Aside` : dress, step: aside > 0 ? (STEPS - 1) * aside : STEPS * beat,
      };
    });

    // On the river side, in front of the others. The sleeves and the bob go by the same stride.
    const [east, north] = alongCurve(bank, gone / length);
    const stride = (run * 5) % 1;
    const beat = ((time - CALM + PERIOD) % PERIOD) * 6 / (PERIOD + CHECK - CALM);
    const hop = 1.6 * Math.sin(TURN * .5 * smooth(turn / .7)) + .45 * Math.sin(TURN * settle);
    const bob = .21 * Math.sin(2 * TURN * beat) * (1 - turn + settle) + .4 * Math.sin(2 * TURN * stride);
    ghosts.push({
      at: [east + .55 * rushing, north + hop + bob - 2.35 * rushing],
      size: height, shown: .96, ...scarfAt(time, beat, turn, stride, settle),
    });
    return ghosts;
  };
}

/** When the red scarf set out on the last run that is over by now. */
export const lastRunFrom = (age: number) => Math.floor((age - CALM) / PERIOD) * PERIOD + CHECK;
