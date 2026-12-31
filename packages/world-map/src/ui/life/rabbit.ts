import { RABBIT, RABBIT_SHEET, SPRIGS } from '../art/rabbit';
import { chance, mix, smooth, TURN } from '../math';
import type { Press } from './interaction';

const { raised, hidden, blink, reach, upturned, stone, peek, flower, grid: [columns], foot, bowl, scale } = RABBIT_SHEET;
const MOUTH = [RABBIT.feet[0] + (bowl[0] - foot[0]) / scale, RABBIT.feet[1] + (foot[1] - bowl[1]) / scale];
/** Seconds from the first tap. A retreat can take longer if a hand stays over the gallery. */
const [STARTLED, HIDDEN, WAIT, RETURN] = [.18, .68, 1.55, .56];
const [GRAB, FLIP, DUCK, PEEK, REPLACE] = [.37, .86, 1.09, .57, 1.05];

/** The last reaction and the earliest the rabbit dares come back out, both relative to the first tap. */
export type Teasing = Readonly<{ taps: number; last: number; back: number }>;
const FIRST_TAP: Teasing = { taps: 1, last: 0, back: WAIT };

/** Remember successive taps through the first flinch, including several between two frames. */
function tease(before?: Teasing, since?: number): Teasing {
  if (since === undefined || !before) return FIRST_TAP;
  if (before.taps === 3) return before;
  const taps = since - before.last < 1.65 ? before.taps + 1 : 1;
  const last = taps === 3 ? Math.max(HIDDEN + .22, since) : since;
  return { taps, last, back: last + (taps === 3 ? DUCK + 1.9 : WAIT) };
}

/** A touch leaves by itself. After a mouse has gone the rabbit listens a little longer. */
function waiting(teasing: Teasing, since: number): Teasing {
  return since + .33 > teasing.back && since < teasing.back ? { ...teasing, back: since + .33 } : teasing;
}
const uncoverAt = ({ taps, back }: Teasing) => back + (taps === 3 ? PEEK + REPLACE : 0);
const returnsAt = (teasing: Teasing) => uncoverAt(teasing) + RETURN;
export function createTeasing() {
  let reaction = FIRST_TAP;
  return {
    reaction: () => reaction,
    press({ since }: Pick<Press, 'since'>) {
      reaction = tease(reaction, since);
      return true;
    },
    taps: true,
    course: {
      lasts: () => returnsAt(reaction),
      /** Hiding the pestle is only its first answer. */
      discovered: () => reaction.taps === 3,
      update(since: number, pointed: boolean) {
        if (pointed) reaction = waiting(reaction, since);
      },
    },
  };
}

const BEAT = 1.28;
const HIGH = 1.01;
const FALL = 2.26;

/** Lift with the whole body, hesitate, strike quickly and rebound once. */
function pound(beat: number) {
  if (beat < .25) return 2.75 * Math.sin(beat * Math.PI / .38);
  if (beat < HIGH) return mix(2.42, raised, smooth((beat - .25) / .68));
  return raised * (1 - ((beat - HIGH) / (BEAT - HIGH)) ** 2);
}

function cover(t: number) {
  if (t < GRAB) return mix(hidden, reach, smooth(t / GRAB));
  if (t < FLIP) return mix(reach, upturned, (t - GRAB) / (FLIP - GRAB));
  return mix(upturned, stone, smooth((t - FLIP) / (DUCK - FLIP)));
}

function flinch(since: number, teasing: Teasing, interrupted: number) {
  const { last, taps, back } = teasing;
  if (since < STARTLED) return mix(interrupted, raised, smooth(since / STARTLED));
  if (since < HIDDEN) return mix(raised, hidden, smooth((since - STARTLED) / (HIDDEN - STARTLED)));
  const leave = uncoverAt(teasing);
  if (since >= leave) return mix(hidden, raised, smooth((since - leave) / RETURN));
  if (taps === 3) {
    if (since < back) return cover(since - last);
    const checking = since - back;
    if (checking < PEEK) return mix(stone, peek, smooth(checking / .16) * smooth((PEEK - checking) / .13));
    return cover(DUCK * (leave - since) / REPLACE);
  }
  const start = taps === 2 ? Math.max(HIDDEN, last) : HIDDEN + 1;
  const wink = (since - start) % 2.53;
  return mix(hidden, blink, smooth(1 - Math.abs(wink - .15) / .15));
}

/** An interrupted stroke drops nothing. A flower already in the air keeps its own time.
 * After a pause the first blow comes from the top of the stroke. */
export function createPounding() {
  let [firstBlow, nextBlow] = [0, 0];
  return (clock: number, since: number | undefined, teasing: Teasing | undefined) => {
    const held = since !== undefined && teasing !== undefined;
    if (held) nextBlow = clock - since + returnsAt(teasing) + BEAT - HIGH;
    else firstBlow = nextBlow;
    const at = clock - firstBlow - (since ?? 0);
    const beat = Math.floor(at / BEAT);
    const work = pound(at - beat * BEAT);
    const pose = held ? flinch(since, teasing, work) : work;
    const flowers = [];
    for (let i = beat; i >= 0; i--) {
      const age = clock - firstBlow - i * BEAT;
      if (age > FALL) break;
      const seed = i + Math.floor(firstBlow * 31);
      const count = chance(seed, 1) < .56 ? 1 : 2;
      for (let n = 0; n < count; n++) {
        const t = (age - n * .09) / (FALL - n * .09 - .26 * chance(seed, n, 2));
        if (t < 0 || t > 1) continue;
        const [x, y] = SPRIGS[(Math.floor(chance(seed, 7) * SPRIGS.length) + n) % SPRIGS.length];
        const drift = t * TURN * 1.39 + chance(seed, n, 3) * TURN;
        const east = mix(x, MOUTH[0], t) + Math.sin(drift) * 1.64 * Math.sin(t * Math.PI);
        const north = mix(y, MOUTH[1], t * (.54 + .46 * t)) + .34 * Math.sin(drift * 2) * t;
        const size = (1.89 - .29 * n) * (1 - .31 * t) + .54 * smooth(1 - t / .1);
        const alpha = smooth(t / .026) * smooth((1 - t) / .14);
        const cell = flower + (Math.floor(t * columns * 2) + n * 2) % columns;
        flowers.push({ east, north, size, alpha, cell });
      }
    }
    // Blending fast turns would show two rims or two handles.
    const fast = (pose > raised && pose < hidden) || (pose > blink && pose < stone);
    return { pose: fast ? Math.round(pose) : pose, flowers };
  };
}
