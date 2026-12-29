import type { Point } from '@daoyuan/world-map/atlas';
import { middleOf, under } from '../art/ground';
import type { Picture } from '../art/index';
import { chance, clamp, mix, smooth, TURN } from '../math';
import type { CourseTimes } from './course';

/** What moves over the painting, as data. Every layer is drawn from these numbers and the clock alone, so nothing is kept between frames. */
export type Hue = readonly [red: number, green: number, blue: number];

/** When a source sends out light: about every so many seconds, and never evenly. Layers that share `every` and `source` do it together; one that is `late` answers the others so many seconds later. */
export type Surge = Readonly<{
  every: number;
  source: number;
  late?: number;
  /** It answers only one of so many. */
  each?: number;
  /** Seconds until what it lit has died down to a third. */
  fade?: number;
}>;

/** An ellipse of the oblique view: `squash` is its height over its width, .5 for a circle that lies flat. */
type Ellipse = Readonly<{ at: Point; radius: number; squash?: number }>;

/** A thin ring of light with highlights that run around it. */
export type Halo = Ellipse & Readonly<{
  kind: 'halo';
  /** Turns a minute, anticlockwise; negative ones run clockwise. */
  turn: number;
  hue: Hue;
  /** Its highlights. */
  second?: Hue;
  strength: number;
}>;

/** A line that goes round, as it is painted: its middle, half its width and half its height. */
export type Ring = readonly [east: number, north: number, across: number, up: number];

/** An array on its platform. Light runs round its painted rings, and they turn against each other. */
export type Dial = Readonly<{
  kind: 'dial';
  /** The lines between one ring and the next, from the inmost out. The outermost ring stands, as things are painted before it. */
  rings: readonly Ring[];
  /** Turns a minute of the inmost ring, anticlockwise; each further one runs the other way, and slower. */
  turn: number;
  /** What stands before the rings in their middle: a beam or a pointer. */
  beam: Readonly<{ east: number; half: number; foot: number; top: number }>;
  hue: Hue;
  strength: number;
  seed?: number;
  /** Rings of light that spread over it from its middle. */
  surge?: Surge;
  /** How many runes of light go round on its outermost ring, where the painting shows none to turn. */
  runes?: number;
}>;

export type Path =
  /** One smooth curve through the points. */
  | Readonly<{ form: 'curve'; points: readonly Point[] }>
  | (Readonly<{ form: 'ellipse' }> & Ellipse)
  /** A coil that climbs `height` from `at`, its radius going from the first to the second. */
  | Readonly<{ form: 'helix'; at: Point; radius: readonly [foot: number, top: number]; height: number; turns: number; squash?: number }>;

export type Trail = Readonly<{
  kind: 'trail';
  path: Path;
  hue: Hue;
  /** Width of the line in 亿里. */
  width: number;
  /** Brightness of the line where no light is, from 0 to 1. */
  line: number;
  /** How many lights run along it. */
  lights: number;
  /** 亿里 a second; negative ones run backwards. */
  speed: number;
  /** Length of a light's tail in 亿里. */
  tail: number;
  /** Size in 亿里 of the stars at the path's points, or at even steps of a round one. */
  stars: number;
}>;

/**
 * Light that runs through lines the painting shows: the strands of a dragon, gold in bark, the links of a chain.
 * The paint itself brightens, so the light lies in the line, and what stands before the line hides it.
 */
export type Vein = Readonly<{
  kind: 'vein';
  /** Each line has lights of its own, unless they run `onward` from one line to the next, behind what hides the way between them. */
  paths: readonly (readonly Point[])[];
  onward?: boolean;
  /** A line that starts within so many 亿里 of an earlier one takes over its light there, as a branch does. */
  join?: number;
  /** The colour the line is painted in, which tells it from what lies around it. */
  hue: Hue;
  /** The colour of its light, where that is deeper than the paint. */
  second?: Hue;
  /** Width in 亿里 of the line, or of the band its strands fill. */
  width: number;
  /** 亿里 from one light to the next, and how far each draws out behind it. With a `surge` one light starts on every line each time instead. */
  gap: number;
  tail: number;
  surge?: Surge;
  /** 亿里 a second; negative ones run backwards. */
  speed: number;
  strength: number;
  /** How far in 亿里 a light shines around its line. */
  halo?: number;
  /** How much of a light shows where its line is painted faintly, from 0 to 1. */
  body?: number;
  /** How much of its light is out for a wonder that is awake there, from 0 to 1. */
  hushed?(awake: CourseTimes): number;
  /** The line lies in water or fire that moves it, so its light is laid on whatever is there. */
  loose?: true;
}>;

/** Painted fire behind a skyline: it licks upward from there, and what stands below the skyline is never touched. */
export type Fire = Readonly<{
  kind: 'fire';
  skyline: readonly Point[];
  /** How high it burns in 亿里. */
  height: number;
  hue: Hue;
  strength: number;
  seed?: number;
}>;

export type Storm = Readonly<{
  kind: 'storm';
  at: Point;
  radius: number;
  hue: Hue;
  /** Seconds between strikes, on average. */
  every: number;
  /** The shortest and the longest bolt in 亿里. */
  reach: readonly [shortest: number, longest: number];
  forks: number;
  strength: number;
  /** Arcs leap in every direction instead of falling. */
  wild?: boolean;
  /** Radius in 亿里 of what gathers light in the middle of the storm until a bolt leaves it upward. */
  source?: number;
}>;

export type Patch = Readonly<{
  kind: 'patch';
  /**
   * `ripples`, `twinkle`, `glow`, `cast`, `swell` and `sign` lie around `at`; the others stand on it. Some are the paint itself:
   * `glow` breathes in its own light, `burn` licks as fire does, a `jet` is a beam that streams, `cast` is the light a source
   * throws on what is around it, a `swell` is a wave of light that wakes all paint of one colour on its way outward, and a
   * `sign` lights up where it is written.
   */
  look: 'flame' | 'plume' | 'column' | 'ripples' | 'twinkle' | 'glow' | 'burn' | 'jet' | 'cast' | 'swell' | 'sign' | 'sun';
  at: Point;
  size: readonly [width: number, height: number];
  hue: Hue;
  /** The heart of a flame, the shadow of a plume, a column or a ripple. */
  second?: Hue;
  strength: number;
  /** How fast it lives. A jet's is in 亿里 a second, negative where it streams down; a swell's in its own reaches. */
  speed?: number;
  seed?: number;
  surge?: Surge;
  /** Where the painting shows the stars that `twinkle`, the brightest first; without them they are strewn over the patch. */
  stars?: readonly Point[];
  /** Seconds from one star to the next, where they are posts that light up one after another in the order they are given. */
  chase?: number;
}>;

/** A few souls or flames that drift along a way one behind the other, and come and go at its ends. */
export type Procession = Readonly<{
  kind: 'procession';
  look: 'soul' | 'flame';
  way: readonly Point[];
  count: number;
  /** 亿里 a second. */
  speed: number;
  /** How high in 亿里 they are where the way begins and where it ends. */
  size: readonly [first: number, last: number];
  hue: Hue;
  /** The heart of a flame. */
  second?: Hue;
  strength: number;
}>;

/** The walkers at the water's edge, with their poses on one sheet. */
export type Ghosts = Pick<Procession, 'way'> & Readonly<{ kind: 'ghosts'; height: number; picture: Picture }>;

/** A way through the air: its points, each with how near to the reader it passes there, from 0 behind all that stands to 1 in front of it. */
export type Way = readonly (readonly [east: number, north: number, near: number])[];

/** What crosses a place now and then and vanishes behind its peaks: the light of a sword, or a furnace that is ridden. */
export type Flight = Readonly<{
  kind: 'flight';
  look: 'sword' | 'furnace';
  /** Who is on the way together, halfway at the same moment: one alone, two whose ways cross, or nobody, for a pause. */
  turns: readonly (readonly Way[])[];
  /** Seconds from one turn to the next. */
  every: number;
  /** 亿里 a second where it passes near. */
  speed: number;
  /** Length in 亿里 of the blade or the vessel where it passes near. */
  length: number;
  hue: Hue;
  strength: number;
}>;

/** Motes in the air. Speeds are pixels a second for weather, and radii in a mote's life around a place. */
export type Motes = Readonly<{
  shape: 'glow' | 'petal' | 'leaf' | 'snow' | 'ember' | 'paper' | 'star' | 'wisp' | 'sand';
  hue: Hue;
  /** A petal's root, a leaf's veins, a slip's ink or an ember that cools. */
  second?: Hue;
  count: number;
  /** Width of the largest in CSS pixels close up, or at any zoom for foreground weather. */
  size: number;
  speed: readonly [x: number, y: number];
  sway?: number;
  /** Radians a second at which they circle the place instead of crossing it; a speed upward winds them up around it. */
  spin?: number;
  /** 1 covers what lies behind it, as snow and petals do; 0 adds light to it. */
  solid?: number;
  /** How far out of focus they are, from 0 to 1, as near things are. */
  soft?: number;
  /** How much nearer than the ground they are: .1 moves them a tenth more than the ground as the camera pans. */
  depth?: number;
}>;
export type Swarm = Motes & Readonly<{ kind: 'motes'; at: Point; radius: number }>;

export type Birds = Readonly<{
  kind: 'birds';
  at: Point;
  radius: number;
  squash: number;
  count: number;
  hue: Hue;
  /** Minutes for one round; negative ones run clockwise. */
  minutes: number;
  /** Wingspan in 亿里. */
  size: number;
}>;

export type Living = Halo | Dial | Trail | Vein | Fire | Storm | Patch | Procession | Ghosts | Flight | Swarm | Birds;

/** A layer comes in between these widths, in pixels of the device. */
const [UNREAD, READ] = [28, 52];

/** How much of a layer shows, for its width on screen in pixels of the device: all of it once it is large enough to read. */
export const presence = (width: number) => smooth((width - UNREAD) / (READ - UNREAD));

/** Seconds since a source last sent out light, or so many times `before` that, and how strongly it did. */
export function surgeAt({ every, source, late = 0, each = 1 }: Surge, clock: number, before = 0): readonly [since: number, power: number] {
  const now = clock - late;
  const start = (beat: number) => (beat + 0.4 * chance(source, beat, 31)) * every;
  const latest = Math.floor(now / every / each) * each;
  const beat = (start(latest) > now ? latest - each : latest) - before * each;
  return [now - start(beat), 0.7 + 0.3 * chance(source, beat, 32)];
}

/** A point of a path: where it lies, the share of the path behind it, and whether it passes in front of the axis (1) or behind it (-1). */
export type Sample = Readonly<{ x: number; y: number; along: number; front: number }>;

const CURVE_STEPS = 24;
const TURN_STEPS = 128;

function around({ at, radius, squash = 0.5 }: Ellipse, turns: number): Point {
  return [at[0] + radius * Math.cos(turns * TURN), at[1] + radius * squash * Math.sin(turns * TURN)];
}

/** A smooth curve through its points, as Catmull and Rom draw it. */
function curved(points: readonly (readonly number[])[]): number[][] {
  const spans = points.length - 1;
  const at = (index: number) => points[clamp(index, 0, spans)];
  return Array.from({ length: spans * CURVE_STEPS + 1 }, (_, step) => {
    const span = Math.min(spans - 1, Math.floor(step / CURVE_STEPS));
    const t = step / CURVE_STEPS - span;
    const [before, from, to, after] = [at(span - 1), at(span), at(span + 1), at(span + 2)];
    return from.map((_, axis) => 0.5 * (2 * from[axis] + (to[axis] - before[axis]) * t
      + (2 * before[axis] - 5 * from[axis] + 4 * to[axis] - after[axis]) * t ** 2 + (3 * from[axis] - before[axis] - 3 * to[axis] + after[axis]) * t ** 3));
  });
}

/** The points of a path, close enough to look smooth at the closest level. Along a round one a light keeps its pace in space, not on screen. */
export function samplesOf(path: Path): readonly Sample[] {
  switch (path.form) {
    case 'curve': {
      const points = curved(path.points);
      let behind = 0;
      const lengths = points.map(([x, y], index) => {
        if (index > 0) behind += Math.hypot(x - points[index - 1][0], y - points[index - 1][1]);
        return behind;
      });
      return points.map(([x, y], index) => ({ x, y, along: lengths[index] / behind, front: 1 }));
    }
    case 'ellipse': return Array.from({ length: TURN_STEPS + 1 }, (_, step) => {
      const along = step / TURN_STEPS;
      const [x, y] = around(path, along);
      return { x, y, along, front: -Math.sin(along * TURN) };
    });
    case 'helix': {
      const steps = Math.ceil(path.turns * TURN_STEPS);
      return Array.from({ length: steps + 1 }, (_, step) => {
        const along = step / steps;
        const radius = path.radius[0] + (path.radius[1] - path.radius[0]) * along;
        const [x, y] = around({ at: path.at, radius, squash: path.squash }, along * path.turns);
        return { x, y: y + path.height * along, along, front: -Math.sin(along * path.turns * TURN) };
      });
    }
  }
}

export const lengthOf = (samples: readonly Sample[]) => samples.reduce((sum, { x, y }, index) => (index === 0 ? sum : sum + Math.hypot(x - samples[index - 1].x, y - samples[index - 1].y)), 0);

/** A point at a share of the distance along a sampled curve, from 0 to 1. */
export function alongCurve(samples: readonly Sample[], share: number): Point {
  let [low, high] = [0, samples.length - 1];
  while (high - low > 1) {
    const middle = (low + high) >>> 1;
    if (samples[middle].along < share) low = middle;
    else high = middle;
  }
  const [before, after] = [samples[low], samples[high]];
  const part = (share - before.along) / (after.along - before.along || 1);
  return [mix(before.x, after.x, part), mix(before.y, after.y, part)];
}

/** Leads a procession on its way: where each of it is at a moment, how high it is, and how far it has come out of the dark. */
export function processionOf({ way, count, speed, size: [first, last] }: Procession): (clock: number) => readonly Readonly<{ at: Point; height: number; shown: number; seed: number }>[] {
  const samples = samplesOf({ form: 'curve', points: way });
  const length = lengthOf(samples);
  return (clock) => Array.from({ length: count }, (_, each) => {
    // They keep no even distance, and sway from side to side on their way.
    const rounds = (clock * speed) / length + (each + 0.9 * chance(count, each, 41)) / count;
    const seed = Math.floor(rounds) * count + each;
    const share = rounds % 1;
    const [east, north] = alongCurve(samples, share);
    const [height, sway] = [(first + (last - first) * share) * (0.7 + 0.3 * chance(seed, 43)), Math.sin(clock * 0.37 + chance(seed, 42) * TURN)];
    return {
      at: [east + 0.35 * height * sway, north + 0.1 * height * Math.sin(clock * 0.9 + seed)],
      height, shown: smooth(share / 0.12) * smooth((1 - share) / 0.12), seed: seed % 97,
    };
  });
}

/** What is far away looks smaller and slower, by this much of its size and pace. */
const seen = (near: number) => 0.6 + 0.4 * near;

/** A point of a way: how many 亿里 and how many seconds after its start, and how near. */
export type Mile = Readonly<{ x: number; y: number; gone: number; when: number; near: number }>;

/** A way measured out for something that flies it at so many 亿里 a second. */
export function milesOf(way: Way, speed: number): readonly Mile[] {
  let [gone, when, last]: [number, number, Point | undefined] = [0, 0, undefined];
  return curved(way).map(([x, y, height]) => {
    const near = clamp(height);
    const step = last ? Math.hypot(x - last[0], y - last[1]) : 0;
    [gone, when, last] = [gone + step, when + step / (speed * seen(near)), [x, y]];
    return { x, y, gone, when, near };
  });
}

/**
 * What something shows on its way after so many seconds, from the air just ahead of it to the end of its streak, each point with
 * how far it lies behind the tip. It is stiff over its own length; its streak leaves it in line, and lies on the curve a length later.
 */
export function flownBy(miles: readonly Mile[], when: number, length: number, streak: number): readonly Sample[] {
  const at = (measure: 'when' | 'gone', value: number): Mile => {
    const next = Math.max(1, miles.findIndex((mile) => mile[measure] >= value));
    const [before, after] = [miles[next - 1], miles[next]];
    const share = Math.max(0, (value - before[measure]) / (after[measure] - before[measure]));
    const mixed = (key: keyof Mile) => before[key] + (after[key] - before[key]) * share;
    return { x: mixed('x'), y: mixed('y'), gone: mixed('gone'), when: mixed('when'), near: mixed('near') };
  };
  const tip = at('when', when);
  const long = length * seen(tip.near);
  const hilt = at('gone', tip.gone - long);
  const ahead = { ...tip, x: tip.x + (tip.x - hilt.x) / 2, y: tip.y + (tip.y - hilt.y) / 2, gone: tip.gone + (tip.gone - hilt.gone) / 2 };
  const behind = miles.filter(({ gone }) => gone < hilt.gone && gone > tip.gone - long * streak).reverse();
  return [ahead, tip, hilt, ...behind].map(({ x, y, gone, near }) => {
    const along = (tip.gone - gone) / long;
    const straight = along > 1 ? smooth(2 - along) : 0;
    const [east, north] = [hilt.x + (hilt.x - tip.x) * (along - 1), hilt.y + (hilt.y - tip.y) * (along - 1)];
    return { x: x + (east - x) * straight, y: y + (north - y) * straight, along, front: near };
  });
}

/** Whose turn it may be at a moment, and how many seconds ago they were halfway. All turns come round, each time in another order. */
export function turnsAt({ turns, every }: Flight, clock: number): readonly Readonly<{ turn: number; since: number }>[] {
  return [-1, 0, 1].map((beside) => {
    const beat = Math.floor(clock / every) + beside;
    const round = Math.floor(beat / turns.length);
    const order = [...turns.keys()].sort((a, b) => chance(round, a, 61) - chance(round, b, 61));
    return { turn: order[beat - round * turns.length], since: clock - (beat + 0.5 + 0.6 * (chance(beat, 62) - 0.5)) * every };
  });
}

const LYING: ReadonlySet<Patch['look']> = new Set(['ripples', 'twinkle', 'glow', 'cast', 'swell', 'sign', 'sun']);
/** Whether a patch lies around its spot instead of standing on it. */
export const lies = ({ look }: Patch) => LYING.has(look);

/** The gauge in 亿里 of what can only be read, or hidden by what stands before it, once its place is so close that the maps are loaded. */
const CLOSE = 22;

/** The width in 亿里 by which a layer is judged: its own, or a few times that of the finest thing in it, which would only be litter before it can be read. */
export function gaugeOf(layer: Living): number {
  switch (layer.kind) {
    // A swarm is mostly air, and what passes close to the reader belongs to a place that is close as well.
    case 'motes': return (layer.radius * 0.62) / (1 + 2 * (layer.depth ?? 0));
    case 'birds': return layer.size * 4;
    case 'ghosts': return layer.height;
    case 'trail': return layer.stars * 5.5;
    case 'flight': return CLOSE;
    case 'patch': return layer.look === 'twinkle' ? CLOSE : reachOf(layer).radius * 2;
    default: return reachOf(layer).radius * 2;
  }
}

type Circle = Readonly<{ at: Point; radius: number }>;
/** A circle that holds some spots. */
export function circle(points: readonly Point[]): Circle {
  const at = middleOf(under(points));
  return { at, radius: Math.max(...points.map(([x, y]) => Math.hypot(x - at[0], y - at[1]))) };
}

/** A circle that holds all a layer draws. */
export function reachOf(layer: Living): Circle {
  switch (layer.kind) {
    // A little more than its line, for the light around it.
    case 'halo': return { at: layer.at, radius: layer.radius * 1.3 };
    case 'dial': {
      const [east, north, across] = layer.rings[layer.rings.length - 1];
      return { at: [east, north], radius: across };
    }
    case 'trail': return circle(samplesOf(layer.path).map(({ x, y }) => [x, y]));
    case 'vein': return circle(layer.paths.flat());
    case 'fire': return circle(layer.skyline.flatMap(([x, y]): Point[] => [[x, y], [x, y + layer.height]]));
    case 'storm': return { at: layer.at, radius: layer.radius + layer.reach[1] };
    case 'patch': {
      // A little more than half of it, for a plume that leans.
      return { at: [layer.at[0], layer.at[1] + (lies(layer) ? 0 : layer.size[1] / 2)], radius: Math.hypot(...layer.size) * 0.6 };
    }
    case 'procession': return circle(layer.way);
    case 'ghosts': {
      const { at, radius } = circle(layer.way);
      return { at, radius: radius + layer.height };
    }
    case 'flight': return circle(layer.turns.flat(2).map(([x, y]) => [x, y]));
    case 'motes': return { at: layer.at, radius: layer.radius * 1.25 };
    case 'birds': return { at: layer.at, radius: layer.radius * 1.2 + layer.size * 2 };
  }
}
