import { clamp, mix, RISE, TILT } from '@daoyuan/world-map/ui/tooling';
import type { Knot, SheetForm } from './forms';
import { amid, between, degrees, smoothstep, type Place, type Seen } from './numbers';
import { SIZES } from './sizes';

/** When something comes, is at its greatest, begins to go and is gone, in seconds after the press. */
export type Life = readonly [comes: number, stands: number, falls: number, gone: number];
/** A strand as it is traced: the spots through which it is seen to go, from where it begins to its end, and how light the water is there. */
export type Strand = readonly (readonly [...spot: Seen, light: number])[];

/** A sheet of water as it is designed: how it stands at its greatest moment, and what it does before and after that. */
export type Sheet = Readonly<{
  /** Its strands, from one side to the other. */
  strands: readonly Strand[];
  /** How far to the north its end stands. It begins on the sea. */
  north: number;
  life: Life;
  /** Over which share of its strands it is torn at their end, and how far from rags (0) to lace (1). */
  torn: number;
  lace: number;
  /** How far in, in map units, it is torn at its first and at its last strand. And how far in it is lost there in the water beside it. */
  sides: readonly [first: number, last: number];
  merges: readonly [first: number, last: number];
  /** Over which share of its strands it comes out of the sea. */
  foot: number;
  /** How much foam runs in it, how much lighter it is than it was traced, how blue (-1) or green (1), and how coarse the brush is. */
  foam: number;
  light: number;
  hue: number;
  brush: number;
  /** How far it is curled when it is born, as a share of how far it is in the end, and how long it is then. */
  curls: number;
  grows: number;
  /** How fast its water runs on while it stands, in map units a second. */
  runs: number;
  /** Whether it lies on the sea, and so does not sink into it when it falls. */
  lies: boolean;
  /** Whether its last strand is its foot, as in a wall round which the water runs. Then all of it stands above that. */
  stands: boolean;
  /** Whether it is there as a whole from the beginning, small, and grows stroke after stroke. All else runs up along its strands. */
  swells: boolean;
  /** From where its foot runs outwards while it rises, and how near to that it begins, as a share of how far it goes. */
  opens?: Readonly<{ middle: Seen; from: number }>;
  /**
   * The ring on which it stands, if it is a piece of a crown: its middle, how far from that its foot is when the crown is open and at first, as a share of that, and at which bearing each of its strands begins and ends (0 is east
   * and 90 north). Its strands are told from their foot then, first outwards and then up.
   */
  ring?: Readonly<{ middle: Place; radius: number; from: number; begins: readonly number[]; ends: readonly number[] }>;
  /**
   * What it grows out of, if that is another sheet and not the sea: on which of its strands, from 0 for the first to 1, and how far up that. Its own strands are told from there, first forwards and then to the left, and its end
   * stands so far to the north of that.
   */
  rides?: Readonly<{ on: Sheet; a: number; v: number }>;
  /** Whether it is before the Kun, and its place among the others: a higher one covers a lower one. */
  near: boolean;
  order: number;
  /** A number of its own, by which all chance in it is decided. */
  seed: number;
}>;
/** What a sheet is unless its design says otherwise. */
const PLAIN = {
  torn: 0.3, lace: 0, sides: [14, 14], merges: [0, 0], foot: 0.18, foam: 0.5, light: 0, hue: 0, brush: 1,
  curls: 0.5, grows: 0.5, runs: 70, lies: false, stands: false, swells: false, near: false,
} as const satisfies Partial<Sheet>;
/** What has to be said of every sheet, and what may be. */
export type Told = Partial<Sheet> & Pick<Sheet, 'strands' | 'north' | 'life' | 'order' | 'seed'>;
export const sheet = (told: Told): Sheet => ({ ...PLAIN, ...told });

/** How far something has come that gathers way and comes to rest again. So nothing goes farther between two pictures of a film than the map can follow. */
export const surge = (share: number) => 1 - (1 - clamp(share) ** 1.35) ** 2.1;
/** The life of what grows out of a sheet so far up that: it is born when the water has come there, and gone when that has been torn away under it. */
export function lifeOn({ life: [comes, stands, falls, gone], torn }: Sheet, v: number, late: number): Life {
  const reached = (1 - (1 - clamp(v)) ** (1 / 2.1)) ** (1 / 1.35);
  const spent = (Math.min((1 - v) / torn, 1.3) + 0.15) / mix(SIZES.SPENT_LOW, SIZES.SPENT_HIGH, v);
  return [mix(comes, stands, reached), stands + late, falls + 0.3 * late, mix(falls, gone, Math.min(spent, 0.9))];
}
/** How far a sheet has come, how far it has gone, and for how many seconds it has been falling. */
const stateOf = ({ life: [comes, stands, falls, gone] }: Sheet, time: number) => ({
  grown: surge((time - comes) / (stands - comes)), fallen: clamp((time - falls) / (gone - falls)), since: Math.max(0, time - falls),
});
/** So fast everything falls after a second, in map units, and so fast a crown is thrown outwards then. And so far a crest rolls over while it falls. */
const [FALLS, THROWN, ROLLS] = [620, 110, 0.9];

// ---- Its strands, as they were told

/** A strand laid out in even steps: which way each goes, how light it is there, and how long all of it is. */
type Line = Readonly<{ begins: Seen; ways: readonly number[]; lights: readonly number[]; long: number }>;
/** The steps to its end, and with those beyond it. */
const [STEPS, ALL] = [60, Math.round(60 * SIZES.BEYOND)];
function lineOf(strand: Strand): Line {
  const fine = Array.from({ length: 241 }, (_, index) => amid(strand, (index / 240) * (strand.length - 1)));
  const gone = [0];
  for (let i = 1; i < fine.length; i += 1) gone.push(gone[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
  const long = gone[gone.length - 1];
  let at = 0;
  const even = Array.from({ length: STEPS + 1 }, (_, step) => {
    const far = (step / STEPS) * long;
    while (at < fine.length - 2 && gone[at + 1] < far) at += 1;
    return between(fine[at], fine[at + 1], clamp((far - gone[at]) / Math.max(1e-6, gone[at + 1] - gone[at])));
  });
  const ways: number[] = [];
  for (let i = 0; i < STEPS; i += 1) {
    const way = Math.atan2(even[i + 1][1] - even[i][1], even[i + 1][0] - even[i][0]);
    // It may turn round more than once.
    const last = ways[i - 1] ?? way;
    ways.push(way + 2 * Math.PI * Math.round((last - way) / (2 * Math.PI)));
  }
  // Beyond its end it goes on bending as it did there.
  const [last, turns] = [ways[STEPS - 1], clamp((ways[STEPS - 1] - ways[STEPS - 6]) / 5, -0.07, 0.07)];
  const lights = even.map(([, , light]) => light);
  for (let i = STEPS; i < ALL; i += 1) {
    ways.push(last + turns * (i - STEPS + 1));
    lights.push(lights[STEPS]);
  }
  return { begins: [even[0][0], even[0][1]], ways, lights, long };
}
const lines = new WeakMap<Sheet, readonly Line[]>();
function linesOf(own: Sheet): readonly Line[] {
  const known = lines.get(own) ?? own.strands.map(lineOf);
  lines.set(own, known);
  return known;
}

// ---- Where they are at a moment

/** Strands of a sheet at a moment, each with its knots at even distances. */
type Net = readonly (readonly Knot[])[];
/** As many strands as the shaders take, each with as many knots, between those that were laid out. */
function netOf(strands: readonly (readonly Knot[])[]): Net {
  const knots = strands.map((spots) => Array.from({ length: SIZES.KNOTS }, (_, knot) => amid(spots, (knot / (SIZES.KNOTS - 1)) * ALL)));
  return Array.from({ length: SIZES.STRANDS }, (_, strand) => {
    const at = (strand / (SIZES.STRANDS - 1)) * (knots.length - 1);
    return Array.from({ length: SIZES.KNOTS }, (__, knot) => amid(knots.map((own) => own[knot]), at));
  });
}
/** Where a spot of a sheet is, so far across and so far along. */
export const spotOn = (net: Net, a: number, v: number): Knot => (
  amid(net.map((strand) => amid(strand, (v / SIZES.BEYOND) * (strand.length - 1))), a * (net.length - 1)));
/** How high up the picture a spot is seen. */
export const seenAt = ([, north, up]: Knot) => TILT * north + RISE * up;

/** The sheets as they stood at the last moments, for what grows out of one asks for it again and again. */
const poses = new Map<number, Map<Sheet, Net>>();
export function posed(own: Sheet, time: number): Net {
  let then = poses.get(time);
  if (!then) {
    if (poses.size > 5) poses.delete([...poses.keys()][0]);
    then = new Map();
    poses.set(time, then);
  }
  const net = then.get(own) ?? (own.ring ? standing(own, own.ring, time) : pose(own, time));
  then.set(own, net);
  return net;
}

/** Where a sheet begins that grows out of another one: where that is seen, how far to the north, and which way it goes. */
export function rootOf({ on, a, v }: NonNullable<Sheet['rides']>, time: number) {
  const net = posed(on, time);
  const [here, before] = [spotOn(net, a, v), spotOn(net, a, v - 0.06)];
  return { east: here[0], up: seenAt(here), north: here[1], way: Math.atan2(seenAt(here) - seenAt(before), here[0] - before[0]) };
}
/** A sheet that is told as it is seen. */
function pose(own: Sheet, time: number): Net {
  const { north, curls, grows, seed, rides, opens, lies, stands, swells } = own;
  const { grown, fallen, since } = stateOf(own, time);
  const root = rides && rootOf(rides, time);
  /** How far its foot has run outwards. It goes on a little while it falls. */
  const ran = opens ? mix(opens.from, 1, grown) + 0.1 * fallen : 1;
  // It grows longer and curls over on the way, and curls on as long as it is there.
  const [stretch, bends] = swells ? [ran, 1] : [mix(grows, 1, grown), mix(curls, 1, grown)];
  const sinks = 0.5 * FALLS * since * since;
  const strands = linesOf(own).map(({ begins, ways, lights, long }, index): readonly Knot[] => {
    let [east, up] = begins;
    let [foot, end, turned] = [up / TILT, north, 0];
    if (root) {
      const [c, s] = [Math.cos(root.way), Math.sin(root.way)];
      [east, up] = [root.east + c * east - s * up, root.up + s * east + c * up];
      [foot, end, turned] = [root.north, root.north + north, root.way];
    } else if (opens) {
      const [x, y] = [mix(opens.middle[0], east, ran), mix(opens.middle[1], up, ran)];
      [east, up, foot, end] = [x, y, y / TILT, north + (y - up) / TILT];
    }
    /** What topples rolls on over to its side. */
    const rolls = lies ? 0 : ROLLS * clamp(2 * (ways[STEPS - 1] - ways[0]), -1, 1) * fallen;
    // All of it falls, and what is highest a little faster. What grows out of another sheet falls with that, and only droops besides. What lies on the sea sinks down upon its foot.
    const dropped = (part: number) => sinks * (root ? 0.24 * part ** 1.5 : lies ? 0.5 * Math.sqrt(part) * mix(0.55, 1, part) : stands ? 0 : mix(0.8, 1, part));
    const spots: Knot[] = [[east, foot, (up - dropped(0) - TILT * foot) / RISE, lights[0]]];
    for (let i = 0; i < ALL; i += 1) {
      const share = (i + 0.5) / STEPS;
      const sways = 0.055 * share * Math.sin(1.7 * time + seed * 1.9 - 2.4 * share + index * 0.35);
      const way = turned + ways[0] + (ways[i] - ways[0]) * bends + rolls * share * share + sways;
      east += (Math.cos(way) * long * stretch) / STEPS;
      up += (Math.sin(way) * long * stretch) / STEPS;
      const part = Math.min(1, (i + 1) / STEPS);
      const at = mix(foot, end, smoothstep(0, 1, part));
      spots.push([east, at, (up - dropped(part) - TILT * at) / RISE, lights[i + 1]]);
    }
    return spots;
  });
  if (!stands) return netOf(strands);
  const last = strands[strands.length - 1];
  return netOf(strands.map((spots) => spots.map((spot, at): Knot => {
    const ground = seenAt(last[at]);
    return [spot[0], ground / TILT, (seenAt(spot) - ground - sinks) / RISE, spot[3]];
  })));
}
/** A piece of a crown. At first its strands lean together like a bud, and then they bend outwards. */
function standing(own: Sheet, { middle, radius, from, begins, ends }: NonNullable<Sheet['ring']>, time: number): Net {
  const { curls, grows, seed } = own;
  const { grown, fallen, since } = stateOf(own, time);
  const [foot, stretch, bends] = [radius * (mix(from, 1, grown) + 0.12 * fallen), mix(grows, 1, grown), mix(curls, 1, grown)];
  return netOf(linesOf(own).map(({ ways, lights, long }, index): readonly Knot[] => {
    let [out, up] = [0, 0];
    const spots: Knot[] = [];
    for (let i = 0; i <= ALL; i += 1) {
      const part = Math.min(1, i / STEPS);
      const drops = 0.5 * FALLS * since * since * mix(0.8, 1, part);
      const [far, bearing] = [foot + out + THROWN * since * part, degrees(mix(begins[index], ends[index], part ** 1.25 * mix(0.5, 1, grown)))];
      spots.push([middle[0] + Math.cos(bearing) * far, middle[1] + Math.sin(bearing) * far, up - drops, lights[i]]);
      if (i === ALL) break;
      const share = (i + 0.5) / STEPS;
      const sways = 0.06 * share * Math.sin(1.9 * time + seed * 1.9 - 2.4 * share + index * 0.6);
      const way = ways[0] + (ways[i] - ways[0]) * (bends + 0.25 * share * fallen) + sways;
      out += (Math.cos(way) * long * stretch) / STEPS;
      up += (Math.sin(way) * long * stretch) / STEPS;
    }
    return spots;
  }));
}

/** A sheet at a moment, as the shaders are told of it. */
export function formOf(own: Sheet, time: number): SheetForm {
  const { life: [comes], torn, lace, sides, merges, foot, foam, light, hue, brush, runs, lies, swells, rides, seed } = own;
  const { grown, fallen } = stateOf(own, time);
  const net = posed(own, time);
  const lengths = linesOf(own);
  const long = lengths.reduce((sum, line) => sum + line.long, 0) / lengths.length;
  // How wide it is a third of the way up, from strand to strand.
  const third = net.map((strand) => strand[Math.floor(SIZES.KNOTS / 3)]);
  const wide = third.slice(1).reduce((sum, knot, index) => sum + Math.hypot(knot[0] - third[index][0], seenAt(knot) - seenAt(third[index])), 0);
  const [front, comesOut] = swells ? [1, smoothstep(0, 0.55, grown)] : [mix(0.04, 1, grown), 1];
  return {
    net, wide: Math.max(wide, 24), long, flow: front * long + runs * (time - comes), seed,
    front, torn, thin: 1.55 * (1 - fallen ** 2) * comesOut, foam, sides, merges, foot, light, hue, brush, lace,
    going: smoothstep(0.45, 1, fallen), drowns: own.ring || rides?.on.ring ? 1 : lies || rides?.on.lies ? 0 : smoothstep(0, 0.45, fallen), spent: fallen,
    deep: rides ? 1 : wide < 90 ? 2 : 3,
  };
}
