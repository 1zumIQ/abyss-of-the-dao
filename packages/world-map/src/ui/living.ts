/** What moves over the painting, as data. Every layer is drawn from these numbers and the clock alone, so nothing is kept between frames. */
export type Point = readonly [east: number, north: number];
export type Hue = readonly [red: number, green: number, blue: number];

/** An ellipse of the oblique view: `squash` is its height over its width, .5 for a circle that lies flat. */
type Ellipse = Readonly<{ at: Point; radius: number; squash?: number }>;

export type Disc = Ellipse & Readonly<{
  kind: 'disc';
  look: 'glyph' | 'halo';
  /** Turns a minute at the rim, anticlockwise; negative ones run clockwise. The middle turns faster. */
  turn: number;
  hue: Hue;
  /** The heart of an array, the highlights of a halo. */
  second?: Hue;
  strength: number;
  /** Any number; another one draws another disc of the same kind. */
  seed?: number;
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
  stars?: number;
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
}>;

export type Patch = Readonly<{
  kind: 'patch';
  /** `ripples` and `twinkle` lie around `at`; the others stand on it. */
  look: 'flame' | 'plume' | 'column' | 'ripples' | 'beam' | 'twinkle';
  at: Point;
  size: readonly [width: number, height: number];
  hue: Hue;
  /** The heart of a flame, the shadow of a plume, a column or a ripple, the bright middle of a beam. */
  second?: Hue;
  strength: number;
  speed?: number;
  seed?: number;
}>;

/** Motes in the air. Speeds are pixels a second for weather, and radii in a mote's life around a place. */
export type Motes = Readonly<{
  shape: 'glow' | 'petal' | 'leaf' | 'snow' | 'ember' | 'paper' | 'star' | 'wisp' | 'sand';
  hue: Hue;
  /** A petal's root, a leaf's veins, a slip's ink or an ember that cools. */
  second?: Hue;
  count: number;
  /** Width of the largest in CSS pixels. */
  size: number;
  speed: readonly [x: number, y: number];
  sway?: number;
  /** Radians a second at which they circle the place instead of crossing it. */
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

export type Living = Disc | Trail | Storm | Patch | Swarm | Birds;

export const smooth = (value: number) => { const t = Math.min(1, Math.max(0, value)); return t * t * (3 - 2 * t); };

/** A layer comes in between these widths, in pixels of the device. */
const [UNREAD, READ] = [28, 52];

/** How much of a layer shows, for its width on screen in pixels of the device: all of it once it is large enough to read. */
export const presence = (width: number) => smooth((width - UNREAD) / (READ - UNREAD));

/** A number from 0 to 1 that follows from its keys, evenly spread and without order. */
export function chance(...keys: readonly number[]): number {
  let hash = 0x9e3779b9;
  for (const key of keys) {
    hash = Math.imul(hash ^ (key | 0), 0x85ebca6b);
    hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
    hash ^= hash >>> 16;
  }
  return (hash >>> 0) / 4_294_967_296;
}

/** A point of a path: where it lies, the share of the path behind it, and whether it passes in front of the axis (1) or behind it (-1). */
export type Sample = Readonly<{ x: number; y: number; along: number; front: number }>;

const TURN = Math.PI * 2;
const CURVE_STEPS = 24;
const TURN_STEPS = 128;

function around({ at, radius, squash = 0.5 }: Ellipse, turns: number): Point {
  return [at[0] + radius * Math.cos(turns * TURN), at[1] + radius * squash * Math.sin(turns * TURN)];
}

/** A smooth curve through its points, as Catmull and Rom draw it. */
function curved(points: readonly Point[]): Point[] {
  const spans = points.length - 1;
  const at = (index: number) => points[Math.min(spans, Math.max(0, index))];
  return Array.from({ length: spans * CURVE_STEPS + 1 }, (_, step) => {
    const span = Math.min(spans - 1, Math.floor(step / CURVE_STEPS));
    const t = step / CURVE_STEPS - span;
    const [before, from, to, after] = [at(span - 1), at(span), at(span + 1), at(span + 2)];
    const blend = (axis: 0 | 1) => 0.5 * (2 * from[axis] + (to[axis] - before[axis]) * t
      + (2 * before[axis] - 5 * from[axis] + 4 * to[axis] - after[axis]) * t ** 2 + (3 * from[axis] - before[axis] - 3 * to[axis] + after[axis]) * t ** 3);
    return [blend(0), blend(1)];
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

/** How far the picture of a disc reaches beyond its radius, for the light around it. */
export const DISC_SPREAD = 1.3;

/** A circle that holds all a layer draws. */
export function reachOf(layer: Living): Readonly<{ at: Point; radius: number }> {
  switch (layer.kind) {
    case 'disc': return { at: layer.at, radius: layer.radius * DISC_SPREAD };
    case 'trail': {
      const points = samplesOf(layer.path);
      const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
      const at: Point = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
      return { at, radius: Math.max(...points.map(({ x, y }) => Math.hypot(x - at[0], y - at[1]))) };
    }
    case 'storm': return { at: layer.at, radius: layer.radius + layer.reach[1] };
    case 'patch': {
      const lies = layer.look === 'ripples' || layer.look === 'twinkle';
      // A little more than half of it, for a plume that leans.
      return { at: [layer.at[0], layer.at[1] + (lies ? 0 : layer.size[1] / 2)], radius: Math.hypot(...layer.size) * 0.6 };
    }
    case 'motes': return { at: layer.at, radius: layer.radius * 1.25 };
    case 'birds': return { at: layer.at, radius: layer.radius * 1.2 + layer.size * 2 };
  }
}
