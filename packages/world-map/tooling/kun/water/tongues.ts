import { mix } from '@daoyuan/world-map/ui/tooling';
import { diceOf } from './dice';
import { amid, degrees, type Seen } from './numbers';
import { lifeOn, posed, rootOf, seenAt, sheet, spotOn, type Life, type Sheet, type Strand, type Told } from './sheet';

type Range = readonly [least: number, most: number];
/** A narrow sheet as it is traced: the spots along its middle, and how light and how wide it is at each. */
export type Middle = readonly (readonly [...spot: Seen, light: number, wide: number])[];

/** Its strands. The side round which it bends lies in the light, and the other in the shade. */
export function tongueAlong(middle: Middle, many = 4): readonly Strand[] {
  const turns = middle.slice(1, -1).reduce((sum, [east, up], index) => {
    const [before, after] = [middle[index], middle[index + 2]];
    return sum + (east - before[0]) * (after[1] - up) - (up - before[1]) * (after[0] - east);
  }, 0);
  const aside = middle.map((_, index) => {
    const [before, after] = [middle[Math.max(0, index - 1)], middle[Math.min(middle.length - 1, index + 1)]];
    const [east, up] = [after[0] - before[0], after[1] - before[1]];
    const long = Math.hypot(east, up);
    return [-up / long, east / long] as const;
  });
  return Array.from({ length: many }, (_, strand) => middle.map(([east, up, light, wide], index) => {
    const share = 0.5 - strand / (many - 1);
    return [east + aside[index][0] * share * wide, up + aside[index][1] * share * wide, light + 0.26 * share * (turns < 0 ? 1 : -1)] as const;
  }));
}
/** Several tongues along the way of one, which lie together at its root and part towards their ends. Only the first is as long as that. */
export function bundleAlong(middle: Middle, many: number, seed: number): readonly Middle[] {
  const dice = diceOf(seed);
  const last = middle.length - 1;
  return Array.from({ length: many }, (_, index) => {
    const [place, short] = [many === 1 ? 0 : index / (many - 1) - 0.5, index === 0 ? 1 : dice.between(0.62, 0.96)];
    const spread = dice.between(-0.5, 0.5);
    return middle.map((__, spot) => {
      const [at, share] = [spot * short, spot / last];
      const [east, up, light, wide] = amid(middle, at);
      const [before, after] = [amid(middle, Math.max(0, at - 0.3)), amid(middle, Math.min(last, at + 0.3))];
      const long = Math.hypot(after[0] - before[0], after[1] - before[1]);
      const off = (wide * (0.62 * place + 0.75 * spread * share * share)) / long;
      return [
        east - (after[1] - before[1]) * off, up + (after[0] - before[0]) * off,
        light - 0.1 * Math.abs(place) + dice.between(-0.05, 0.05), wide * mix(0.72, 0.5, share),
      ] as const;
    });
  });
}

type Fingers = Readonly<{
  many: number;
  /** On which strands of the sheet they stand, from 0 for the first to 1, and how far up those. */
  along?: Range;
  v?: Range;
  long: Range;
  wide: Range;
  /** How far they bend, in degrees, and how far they lean away from their strand at first. To the left is above 0. */
  bends: Range;
  leans?: Range;
  seed: number;
}>;
/** Small tongues that run out of the torn end of a sheet and curl over, no two alike and few of them long. */
export function fingersOn(on: Sheet, { many, along = [0, 1], v = [0.7, 0.86], long, wide, bends, leans = [-12, 12], seed }: Fingers): readonly Sheet[] {
  const dice = diceOf(seed);
  return Array.from({ length: many }, (_, index) => {
    const size = dice.next() ** 1.8;
    const [reach, broad, bend, lean] = [mix(...long, size), mix(...wide, size), degrees(dice.between(...bends)), degrees(dice.between(...leans))];
    let [forwards, aside] = [0, 0];
    const middle = Array.from({ length: 7 }, (__, spot) => {
      const q = spot / 6;
      if (spot > 0) {
        const way = lean + bend * (q - 1 / 12) ** 1.35;
        [forwards, aside] = [forwards + (Math.cos(way) * reach) / 6, aside + (Math.sin(way) * reach) / 6];
      }
      return [forwards, aside, 0.56 + 0.16 * q, broad * (1.12 - q) ** 0.6] as const;
    });
    const late = dice.between(0, 0.22);
    const rides = { on, a: mix(...along, (index + dice.between(0.1, 0.9)) / many), v: dice.between(...v) };
    return sheet({
      strands: tongueAlong(middle, 3), north: -30, life: lifeOn(on, rides.v, late), rides,
      torn: 0.4, sides: [3, 0], merges: [0, 10], foot: 0.45, foam: 0.7, curls: 0.35, grows: 0.35,
      near: on.near, order: on.order + 0.02 + 0.001 * index, seed: seed + index,
    });
  });
}

/** Where on a sheet a tongue grows that was traced beside it, when both are at their greatest, and that tongue as it is told from there. */
function grownOn(on: Sheet, middle: Middle): Readonly<{ rides: NonNullable<Sheet['rides']>; middle: Middle }> {
  const [, then] = on.life;
  const net = posed(on, then);
  let [rides, least] = [{ on, a: 0, v: 0 }, Infinity];
  for (let a = 0; a <= 25; a += 1) {
    for (let v = 5; v <= 50; v += 1) {
      const spot = spotOn(net, a / 25, v / 50);
      const off = Math.hypot(spot[0] - middle[0][0], seenAt(spot) - middle[0][1]);
      if (off < least) [rides, least] = [{ on, a: a / 25, v: v / 50 }, off];
    }
  }
  const root = rootOf(rides, then);
  const [c, s] = [Math.cos(root.way), Math.sin(root.way)];
  return { rides, middle: middle.map(([east, up, ...more]) => {
    const [x, y] = [east - root.east, up - root.up];
    return [c * x + s * y, c * y - s * x, ...more] as const;
  }) };
}

/** What was traced in a design (`tracing.py`), by name: broad sheets by their strands, and tongues by their middle. */
type Traced<Broad extends string, Narrow extends string> = Readonly<{
  sheets: Readonly<Record<Broad, readonly (readonly (readonly number[])[])[]>>;
  tongues: Readonly<Record<Narrow, readonly (readonly number[])[]>>;
}>;
/** How a traced sheet is told: `late` is by how many seconds it is behind the others, and `comes` when it leaves the water on which it grows, if that is not at once. */
type Timed = Omit<Told, 'strands' | 'north' | 'life'> & Partial<Pick<Told, 'north' | 'life'>> & Readonly<{ late?: number; comes?: number }>;
/** A tongue may grow out of a sheet, and else it stands on the sea. */
type Growing = Timed & Readonly<{ on?: Sheet }>;
type Common = Readonly<{
  /** The life that all share. */
  life: (late?: number, comes?: number) => Life;
  /** How late a tongue is, if nothing else is said. */
  lags: number;
}> & Omit<Partial<Sheet>, 'life'> & Pick<Sheet, 'north'>;
/** Makes sheets out of what was traced in a design, with all that they have in common. */
export function sheetsOf<Broad extends string, Narrow extends string>({ sheets, tongues }: Traced<Broad, Narrow>, { life, lags, ...common }: Common) {
  return {
    broad: (name: Broad, { late, comes, ...told }: Timed) => (
      sheet({ strands: sheets[name] as unknown as readonly Strand[], life: life(late, comes), ...common, ...told })),
    /** A tongue as a bundle of so many. */
    bundle: (name: Narrow, many: number, { late = lags, comes, on, ...told }: Growing) => {
      const traced = tongues[name] as unknown as Middle;
      const { rides, middle } = on ? grownOn(on, traced) : { rides: undefined, middle: traced };
      return bundleAlong(middle, many, told.seed).map((each, index) => sheet({
        strands: tongueAlong(each), torn: 0.4, sides: [4, 0], merges: [0, 16], foot: 0.3, foam: 0.7,
        ...(rides ? { rides, north: -30, life: lifeOn(rides.on, rides.v, late + 0.03 * index) } : { ...common, life: life(late + 0.03 * index, comes === undefined ? comes : comes + 0.03 * index) }),
        curls: 0.45, grows: 0.4, ...told, order: told.order + 0.01 * (many - index), seed: told.seed + 3 * index,
      }));
    },
  };
}
