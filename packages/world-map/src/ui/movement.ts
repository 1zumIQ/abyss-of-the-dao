import { chance, smooth, type Point } from './living';

/** A thing cut out of the painting together with the ground behind it, so that it can really move. */
export type Piece = Readonly<{
  /**
   * What it is, which says how it moves. A `body` flies with its `wing` and `tail`, a `craft` with its fire; `adrift` is what lies on the water;
   * `ground` lies behind a wheel and `front` stands before something, and neither moves.
   */
  kind: 'body' | 'wing' | 'tail' | 'bird' | 'craft' | 'cloth' | 'awning' | 'ghost' | 'hanging' | 'stalk' | 'sleeper' | 'adrift' | 'boat' | 'isle' | 'chain' | 'disc' | 'ground' | 'front';
  /** Its picture on the sheet of its place: corner, width and height in pixels. */
  sheet: readonly [x: number, y: number, width: number, height: number];
  /** The corner of the ground behind it, a picture so many times smaller. */
  ground?: readonly [x: number, y: number, smaller: number];
  /** Where the north-west corner of the picture was painted. */
  at: Point;
  /** What holds it, and its free end. */
  hinge: Point;
  end: Point;
  /** The middle and the span of the whole it belongs to, be it a beast, a flock, an isle or a leaf; each half of a beast is a wing with its share of the body. */
  body?: readonly [east: number, north: number, span: number];
  /** The two ends of the way a boat or a craft goes, measured from where it was painted. */
  course?: readonly [Point, Point];
  /** How easily it moves: 1 for a banner that hangs or a lantern, 2 for a flag or a ribbon that flies, less for a bell, 0 for a hall on chains, which only rises and sinks. */
  loose?: number;
  /** Water that comes down from an isle: it goes with the isle, and its paint still runs. */
  runs?: true;
  /** Turns a minute of a disc, anticlockwise, and its height over its width. */
  turn?: number;
  flat?: number;
}>;

/** A wheel whose paint was unrolled into a band. It is laid back between the rings it was painted with, a little farther round each moment, so it keeps its shape. */
type Wheel = Readonly<{
  /** The band: angles anticlockwise from the east, rows from the hub out. */
  sheet: Piece['sheet'];
  /** A small picture of the light and the mist that lie over the wheel and do not turn with it, laid out like the band. */
  veil: Piece['sheet'];
  turn: number;
  /** Ellipses that follow each other outward: middle, half axes, tilt, and the row of the band that lies on each. */
  rings: readonly (readonly [east: number, north: number, halfWidth: number, halfHeight: number, tilt: number, row: number])[];
}>;

/** What was cut out of one place, on one picture. */
export type Sheet = Readonly<{
  /** The window it all lies in. */
  at: readonly [east: number, north: number, half: number];
  /** The picture of what a boat draws behind it, from its stern to the right. */
  wake?: Piece['sheet'];
  wheels?: readonly Wheel[];
  pieces: readonly Piece[];
}>;

/** How a piece differs from how it was painted. Angles are in radians, anticlockwise. */
export type Pose = Readonly<{
  move: Point;
  /** As a whole, and besides about its hinge, at the root and at the tip. */
  tilt: number;
  root: number;
  tip: number;
  /** How far waves blow it about, and where they are. */
  wave: number;
  phase: number;
  /** How far its middle rises towards its free end, in 亿里. */
  swell: number;
  /** How wide it still looks, for a bird that turns away. */
  wide: number;
}>;

export const PAINTED: Pose = { move: [0, 0], tilt: 0, root: 0, tip: 0, wave: 0, phase: 0, swell: 0, wide: 1 };

/** A pose on its way from the painted one, of which it is so big a share. */
export const eased = ({ move: [east, north], tilt, root, tip, wave, phase, swell, wide }: Pose, share: number): Pose => ({
  move: [east * share, north * share], tilt: tilt * share, root: root * share, tip: tip * share, wave: wave * share, phase, swell: swell * share, wide: 1 + (wide - 1) * share,
});

const TURN = Math.PI * 2;
const DEGREE = TURN / 360;

/** A phase that belongs to a spot, so that no two things move in step. */
const ownOf = ([east, north]: Point, key = 0) => chance(Math.round(east * 8), Math.round(north * 8), key) * TURN;

/** How many times something beats its wings in a row, and the seconds from one such bout to the next. */
type Bout = Readonly<{ least: number; most: number; every: number }>;
const [HEAVY, LIGHT]: readonly Bout[] = [{ least: 2, most: 4, every: 15 }, { least: 5, most: 12, every: 9 }];

/** How far wings are down, from 0 where they were painted to 1: some beats, each time another number of them, then a glide. */
export function strokeOf(clock: number, beat: number, own: number, { least, most, every }: Bout = HEAVY): number {
  const bouts = clock / every + own;
  const bout = Math.floor(bouts);
  const beats = least + Math.floor(chance(bout, own * 99, 1) * (most - least + 1));
  const at = ((bouts - bout) * every - chance(bout, own * 99, 2) * (every - (most + 1) * beat)) / beat;
  if (at < 0 || at > beats) return 0;
  // Down with force and up again more slowly; the first and the last beat are not as deep.
  const stroke = at % 1;
  return smooth(stroke < 0.42 ? stroke / 0.42 : (1 - stroke) / 0.58) * (at < 1 || at > beats - 1 ? 0.75 : 1);
}

/** A swing of so many seconds, with a slower one under it that keeps it from beating like a clock. */
const swing = (clock: number, period: number, own: number) => 0.7 * Math.sin((clock / period) * TURN + own) + 0.3 * Math.sin((clock / period) * TURN * 0.61 + 2 * own);

/** How a part moves when the whole leans about a middle so far east and north of the part's own hinge. */
const leaning = ([x, y]: Point, tilt: number): Point => [x * (Math.cos(tilt) - 1) - y * Math.sin(tilt), x * Math.sin(tilt) + y * (Math.cos(tilt) - 1)];

/** A beast on the wind: it drifts and leans, its wings beat and its tail waves. */
function fly({ kind, hinge, end, body: [east, north, span] = [...hinge, 0] }: Piece, clock: number): Pose {
  const wave = (period: number, key: number, late = 0) => Math.sin(((clock - late) / period) * TURN + ownOf([east, north], key));
  // Small ones beat faster.
  const beat = 1.25 * Math.sqrt(span / 50);
  const down = (late: number) => strokeOf(clock - late * beat, beat, ownOf([east, north]));
  const tilt = 2.2 * DEGREE * wave(13, 5);
  const [x, y] = leaning([hinge[0] - east, hinge[1] - north], tilt);
  const move: Point = [
    span * (0.06 * wave(23, 1) + 0.02 * wave(9.7, 2)) + x,
    span * (0.036 * wave(17, 3) + 0.01 * wave(7.3, 4) + 0.018 * down(0.2)) + y,
  ];
  const side = end[0] < hinge[0] ? DEGREE : -DEGREE;
  if (kind === 'body') return { ...PAINTED, move, tilt };
  if (kind === 'tail') return { ...PAINTED, move, tilt, root: side * 2 * wave(4.3, 6), tip: side * 9 * wave(4.3, 6, 0.7) };
  const flex = 1.2 * wave(3.7, 7);
  // The tip follows the shoulder a little later, so the wing bends as it beats.
  return { ...PAINTED, move, tilt, root: side * (15 * down(0) + flex), tip: side * (24 * down(0.13) + 2 * flex) };
}

/** A small bird goes round with its flock from where it was painted, wide and flat, beats its wings and glides, and looks narrow where it turns. */
function circle({ hinge, body: [east, north, span] = [...hinge, 12] }: Piece, clock: number, age: number): Pose {
  const [round, own] = [(age / (26 + 1.6 * span)) * TURN, ownOf([east, north])];
  // Each keeps its place in the flock only roughly.
  const late = 0.5 * (chance(Math.round(hinge[0] * 8), Math.round(hinge[1] * 8)) - 0.5);
  const at = (angle: number): Point => [span * Math.cos(angle), 0.2 * span * Math.sin(angle) + 0.07 * span * Math.sin(2.7 * angle)];
  const [[x0, y0], [x, y]] = [at(own), at(own + round + late)];
  const down = strokeOf(clock, 0.42, ownOf(hinge, 1), LIGHT);
  const heading = Math.sin(own + round + late);
  return { ...PAINTED, move: [x - x0, y - y0 + 0.12 * down], tilt: -0.16 * heading * Math.abs(heading), root: -0.75 * down + 0.05, tip: -1.15 * down + 0.1, wide: 0.5 + 0.5 * Math.abs(heading) };
}

/** A furnace that flies: it pushes forward and falls back between the ends of its course, sways across it and leans; the fire behind it flickers. */
function steer({ hinge, loose = 0, body: [east, north] = [...hinge, 0], course: [from, to] = [[0, 0], [0, 0]] }: Piece, clock: number): Pose {
  const own = ownOf([east, north]);
  const [push, aside] = [0.5 + 0.5 * swing(clock, 9.5, own), 0.22 * swing(clock, 6.1, 3 * own)];
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const tilt = DEGREE * 4 * swing(clock, 7.3, own + 1);
  const [x, y] = leaning([hinge[0] - east, hinge[1] - north], tilt);
  return { ...PAINTED, move: [from[0] + push * dx - aside * dy + x, from[1] + push * dy + aside * dx + y], tilt, wave: loose, phase: clock * 11 };
}

/** A flower nods on its stalk, the tall ones slowly, and rides on the leaf it grows from. */
function nod(piece: Piece, clock: number): Pose {
  const length = lengthOf(piece) / 2;
  const [angle, period, own] = [(DEGREE * 8 * (piece.loose ?? 1)) / Math.sqrt(length + 10), 3 + 0.55 * Math.sqrt(length), ownOf(piece.hinge)];
  return { ...(piece.body ? rock(piece, clock) : PAINTED), root: 0.35 * angle * swing(clock, period, own), tip: angle * swing(clock - 0.5, period, own) };
}

/** What lies on the water gives with the swell, the small more than the large, and all that stands on it goes with it. */
function rock({ hinge, end, loose = 1, body: [east, north, span] = [...hinge, 2 * Math.hypot(end[0] - hinge[0], end[1] - hinge[1])] }: Piece, clock: number): Pose {
  const own = ownOf([east, north]);
  const period = 3.6 + 0.06 * span;
  const tilt = DEGREE * loose * (26 / (span + 12)) * swing(clock, period, own);
  const [x, y] = leaning([hinge[0] - east, hinge[1] - north], tilt);
  return { ...PAINTED, move: [0.8 * loose * swing(clock, 5.3 * period, 2 * own) + x, 0.24 * loose * swing(clock, 0.83 * period, 3 * own) + y], tilt };
}

/** Land in the air rises and sinks on it, the large slower and less than the small, and what hangs from it goes with it. */
function hover({ kind, hinge, loose = 1, body: [east, north, span] = [...hinge, 0] }: Piece, clock: number): Pose {
  const own = ownOf([east, north]);
  const time = (clock / (5 + span / 12)) * TURN + own;
  const rise = 1.2 + 6 / (span + 6);
  // Chains are held at both ends and only stretch.
  const tilt = kind === 'chain' ? 0 : loose * DEGREE * (12 / (span + 6)) * Math.sin(time * 0.47 + 2 * own);
  const [x, y] = leaning([hinge[0] - east, hinge[1] - north], tilt);
  // A slower breath under the first keeps it from beating like a clock.
  return { ...PAINTED, move: [loose * 0.35 * rise * Math.sin(time * 0.61 + own) + x, rise * (0.75 * Math.sin(time) + 0.25 * Math.sin(time * 0.37 + own)) + y], tilt };
}

/** 亿里 a second of a boat under way, and the shortest rest at either end. */
const [PACE, REST] = [1.1, 5];

/**
 * How far a boat is on its way, from 0 to 1, so many seconds after it left the share of it where it was painted:
 * over, a rest, back again and another rest. Half of them are on their way back when they begin.
 */
export function crossingOf(age: number, seconds: number, painted: number, own: number): number {
  const leg = seconds + REST + own;
  // The time at which a smooth way has come so far.
  const reached = (share: number) => seconds * (0.5 - Math.sin(Math.asin(1 - 2 * share) / 3));
  const at = (age + (own < Math.PI ? reached(painted) : leg + reached(1 - painted))) % (2 * leg);
  return at < leg ? smooth(at / seconds) : 1 - smooth((at - leg) / seconds);
}

const lengthOf = ({ hinge, end }: Piece) => 2 * Math.hypot(end[0] - hinge[0], end[1] - hinge[1]);

/** Where a boat is on its course; one that lies at the bank gives a little with the water. */
function under({ hinge, course: [from, to] = [[-0.3, -0.1], [0.3, 0.1]] }: Piece, age: number): Point {
  const [east, north] = [to[0] - from[0], to[1] - from[1]];
  const length = Math.hypot(east, north);
  const painted = Math.min(1, Math.max(0, -(from[0] * east + from[1] * north) / length ** 2));
  const share = crossingOf(age, Math.max(9, length / PACE), painted, ownOf(hinge));
  return [from[0] + east * share, from[1] + north * share];
}

/** A boat rocks on the water, the small ones quicker, and those with a course go to and fro on it. */
function sail(piece: Piece, clock: number, age: number): Pose {
  const [own, length, [east, north]] = [ownOf(piece.hinge), lengthOf(piece), under(piece, age)];
  const time = (clock / (2.1 + 0.11 * length)) * TURN + own;
  const tilt = DEGREE * Math.max(0.5, 1.5 - 0.04 * length) * (0.7 * Math.sin(time) + 0.3 * Math.sin(time * 0.61 + own));
  return { ...PAINTED, move: [east, north + 0.011 * length * Math.sin(time * 0.83 + 2 * own)], tilt };
}

/** What a boat draws behind it: how large it is, where it points and how plain it shows, which is as much as the boat makes way. */
export function wakeOf(piece: Piece, age: number): Readonly<{ move: Point; tilt: number; length: number; shown: number }> {
  const [before, after] = [under(piece, age - 0.5), under(piece, age + 0.5)];
  const [east, north] = [after[0] - before[0], after[1] - before[1]];
  return { move: under(piece, age), tilt: Math.atan2(-north, -east), length: 1.9 * lengthOf(piece), shown: Math.min(1, Math.hypot(east, north) / PACE) };
}

/** How full a sleeper's lungs are, from 0 to 1, over a breath. */
export function breathOf(breaths: number): number {
  const at = breaths - Math.floor(breaths);
  return at < 0.36 ? smooth(at / 0.36) : 1 - smooth((at - 0.4) / 0.48);
}

/** How far something that turns so often a minute has come round. */
export const turnedBy = (turn: number, clock: number) => ((clock * turn) / 60 % 1) * TURN;

/** Where a piece is at a moment, and so many seconds after its place came into view: what goes far sets out from where it was painted. */
export function poseOf(piece: Piece, clock: number, age: number): Pose {
  switch (piece.kind) {
    case 'body':
    case 'wing':
    case 'tail': return fly(piece, clock);
    case 'bird': return circle(piece, clock, age);
    case 'craft': return steer(piece, clock);
    case 'cloth': return { ...PAINTED, wave: piece.loose ?? 1, phase: clock * 3.1 + ownOf(piece.hinge) };
    // Held at the wall and at its poles, it can only fill with wind and sink again.
    case 'awning': return { ...PAINTED, swell: -0.07 * (1 + swing(clock, 4.7, ownOf(piece.hinge))), wave: 0.7, phase: clock * 2.3 + ownOf(piece.hinge) };
    // A spirit is slower than cloth and wanders over the water it rises from.
    case 'ghost': return { ...PAINTED, move: [1.5 * swing(clock, 19, ownOf(piece.hinge)), 0.35 * swing(clock, 7, ownOf(piece.hinge, 1))], wave: 5, phase: clock * 1.5 + ownOf(piece.hinge) };
    case 'stalk': return nod(piece, clock);
    // Five seconds for a breath: in faster than out, and a rest before the next.
    case 'sleeper': return { ...PAINTED, swell: 0.3 * breathOf(clock / 5.2 + ownOf(piece.hinge)) };
    case 'adrift': return rock(piece, clock);
    case 'boat': return sail(piece, clock, age);
    case 'isle':
    case 'chain': return hover(piece, clock);
    // The longer it hangs the slower it swings, and more when the wind has pushed it for a while.
    case 'hanging': return { ...PAINTED, tilt: DEGREE * 3.2 * (piece.loose ?? 1) * swing(clock, Math.sqrt(1.1 + 0.62 * lengthOf(piece) / 2), ownOf(piece.hinge)) * (0.6 + 0.4 * Math.sin(clock / 13 + ownOf(piece.hinge, 1))) };
    case 'disc': return { ...PAINTED, tilt: turnedBy(piece.turn ?? 0, clock) };
    case 'ground':
    case 'front': return PAINTED;
  }
}
