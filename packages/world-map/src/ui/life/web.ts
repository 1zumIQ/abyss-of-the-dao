import type { Point } from '@daoyuan/world-map/atlas';
import { HUB, PINS, SPOKES, webGround, webSpot } from '../art/web';
import { chance, mix, smooth } from '../math';

/** Even a pluck on the easternmost stay reaches the crag before the cloud parts. */
export const WEB_TIME = { follow: 1.65, part: 3.05, lift: 4.25, settle: 4.78, touch: 5.68, hide: 5.87, clear: 7.1, end: 8.8 } as const;

export const WEB_COURSE = {
  lasts: () => WEB_TIME.end,
  shot: {
    enters: 1.1, leaves: 1.45,
    view(since: number, aspect: number) {
      const { follow, lift, hide, clear } = WEB_TIME;
      const far = smooth((since - follow) / (lift - follow)) * smooth((clear - since) / (clear - hide));
      // On a phone follow the silk up the valley, leaving the outer stays beyond the sides.
      const tall = smooth((1.45 - aspect) / .85);
      const half = mix(651 - 289 * tall, 556 - 232 * tall, far);
      const x = mix(1014 + 45 * tall, 703, far);
      const y = mix(529, 333, far);
      const rise = mix(405, 350, far);
      return { bounds: webGround(x - half, y - rise, x + half, y + rise), behind: 'qingmu' };
    },
  },
} as const;

/** Unequal turns of the catching silk. A few gaps between them let the rock through. */
const TURNS = [.069, .128, .205, .286, .379, .485, .602, .714, .85, 1];
const HUB_ID: number = PINS.length;
const STAY_STEPS = 3;
/** Four travel distances per row in the shaders. */
export const WEB_ROWS = Math.ceil((PINS.length + 1 + SPOKES.length * (TURNS.length + STAY_STEPS - 1)) / 4);

/** The threads share their knots. Build this once, when a bank of mist first passes the valley. */
export function weave() {
  const knots: Point[] = [...PINS, HUB];
  const threads: number[] = [];
  const edges: [number, number][][] = knots.map(() => []);
  const knot = (point: Point) => {
    edges.push([]);
    return knots.push(point) - 1;
  };
  const tie = (a: number, b: number, bowX: number, bowY: number, weight: number) => {
    const [[x, y], [u, v]] = [knots[a], knots[b]];
    const span = Math.hypot(u - x, v - y);
    edges[a].push([b, span]);
    edges[b].push([a, span]);
    threads.push(x, y, u, v, bowX, bowY, weight, chance(a, b), a, b);
  };

  let last = SPOKES.map(() => HUB_ID);
  for (const [turn, share] of TURNS.entries()) {
    const row = SPOKES.map(([x, y], i) => {
      const t = share + (share < 1 ? (chance(i, turn) - .5) * Math.min(.052, share * .42) : 0);
      const hang = 4 * t * (1 - t);
      const end = knot([mix(HUB[0], x, t) + (chance(i) - .5) * 8 * hang, mix(HUB[1], y, t) + 9 * hang]);
      tie(last[i], end, 0, .18, .74 + .47 * chance(i));
      return end;
    });
    for (const [i, a] of row.entries()) {
      if (share < 1 && chance(i, turn, 5) < .12) continue;
      const b = row[(i + 1) % row.length];
      // The scallops pull in towards the hub. Near the lower rim the weight of the water nearly straightens them.
      const [dx, dy] = [knots[b][0] - knots[a][0], knots[b][1] - knots[a][1]];
      const pull = .085 + .078 * chance(a, 1);
      tie(a, b, -dy * pull, dx * pull + .047 * Math.hypot(dx, dy), share === 1 ? 1.1 : .41 + .39 * chance(a));
    }
    last = row;
  }
  for (const [i, [x, y, pin]] of SPOKES.entries()) {
    const [u, v] = PINS[pin];
    const sag = Math.abs(x - u) * (.042 + .075 * chance(i, 7));
    let start = last[i];
    for (let step = 1; step <= STAY_STEPS; step++) {
      const t = step / STAY_STEPS;
      const end = step === STAY_STEPS ? pin : knot([mix(x, u, t), mix(y, v, t) + 4 * sag * t * (1 - t)]);
      tie(start, end, 0, sag / STAY_STEPS ** 2, 1.38);
      start = end;
    }
  }

  /** Only a press walks the net. Light and displacement both arrive by the shortest path over real strands, never across a hole. */
  function travel(spot: Point) {
    let [nearest, least] = [HUB_ID, Infinity];
    knots.forEach(([x, y], id) => {
      const [east, north] = webSpot(x, y);
      const distance = Math.hypot(east - spot[0], north - spot[1]);
      if (distance < least) [nearest, least] = [id, distance];
    });
    const lengths = new Float32Array(WEB_ROWS * 4).fill(Infinity);
    lengths[nearest] = 0;
    const queue = [nearest];
    for (const a of queue) {
      for (const [b, length] of edges[a]) {
        const next = Math.fround(lengths[a] + length);
        if (next >= lengths[b]) continue;
        lengths[b] = next;
        queue.push(b);
      }
    }
    return lengths;
  }
  return { threads: Float32Array.from(threads), travel };
}
