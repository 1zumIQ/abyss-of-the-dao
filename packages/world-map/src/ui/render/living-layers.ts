import type { Point } from '@daoyuan/world-map/atlas';
import { GHOST_SHEET } from '../art/ghosts';
import type { Picture } from '../art/index';
import { weatherAt } from '../life/atmosphere';
import { CLIFF, createWalk, FLURRY, STEPS } from '../life/footprints';
import { ghostsOf } from '../life/ghosts';
import { carrierOf } from '../life/isles';
import { DUST_SPEED, SWEEP } from '../life/monk';
import {
  flownBy, gaugeOf, lengthOf, lies, milesOf, presence, processionOf, reachOf, samplesOf, surgeAt, turnsAt,
  type Birds, type Dial, type Fire, type Flight, type Ghosts, type Halo, type Hue, type Living, type Motes, type Patch, type Path, type Procession, type Sample, type Storm, type Surge, type Swarm, type Trail, type Vein,
} from '../life/living';
import { boltOf, chargeAt, flare, type Strike } from '../life/storm';
import { chance, clamp, smooth, TURN } from '../math';
import { DIAL_RINGS, JET_SPREAD, JOINTS, PLUME_FOOT, SHAPES, STREAK } from './contract';
import type { Device, Mesh } from './device';
import { latest, touches, type Frame, type Look } from './look';
import { gridOf, joined, QUAD, seedsOf } from './meshes';
import { paintOpacity, type Pictures } from './pictures';
import { lengthOf as rowLength, type Numbers, type Pipeline } from './pipelines';
import type { Draw, DrawCall } from './recorder';
import { airOf, curtainOf, forkedOf, linesOf, ribbonOf } from './ribbons';

type LayerFrame = Pick<Frame, 'look' | 'clock' | 'seconds' | 'pan' | 'now' | 'moving' | 'awake'>;

export type LivingLayers = Readonly<{
  /** Makes the layers ready before they first show, one in each step. */
  prepare(): Generator<undefined, void, undefined>;
  /** The pictures of just those layers that are large enough and in view. */
  pictures(look: Look): readonly Picture[];
  /** Draws the layers of the places in view, in the order they are listed. */
  paint(draw: Draw, frame: LayerFrame, strikes: readonly Strike[]): void;
  /** Draws what falls or drifts before all of them. */
  weather(draw: Draw, frame: LayerFrame, headwind: number, sweep: number): void;
}>;

/** What a layer is drawn with at a moment. */
type Brush = Readonly<{
  draw: Draw;
  frame: LayerFrame;
  /** How much of the layer shows. */
  amount: number;
  /** Where a spot is on the canvas, or something `depth` nearer than it, with all that carries it. */
  on(spot: Point, depth?: number): Point;
  /** The strikes that burn on the whole map. */
  strikes: readonly Strike[];
}>;
type Painter = (brush: Brush) => void;
type Ink = Readonly<{ hue: Hue; second?: Hue; strength?: number; seed?: number }>;
/** What is drawn with ink, and what of that lies on a rectangle. */
type Inked = { [Name in Pipeline]: Numbers<Name> extends Readonly<{ hue: unknown }> ? Name : never }[Pipeline];
type Surroundings = DrawCall<Inked>['textures'] & Omit<DrawCall<'ghosts'>['textures'], 'picture'>;
type Panel = { [Name in Inked]: Numbers<Name> extends Readonly<{ lean: unknown }> ? Name : never }[Inked];
/** What a pipeline reads beside its ink. */
type Own<Name extends Inked> = Omit<Numbers<Name>, keyof Ink | 'amount'>;

/** Layers drawn at once. The largest go first, so no device pays for what is hardly there. */
const MOST = 64;
const SEEDS = 260;
/** Seconds of its way that a mote draws out behind it. */
const DRAWN: Readonly<Partial<Record<Motes['shape'], number>>> = { ember: 0.22, sand: 0.05, snow: 0.015 };
/** Width in 亿里 of the light on a post. */
const POST = 7.5;
/** Seconds between the moments at which a star field may drop a star, and how long one falls. */
const [METEOR_BEAT, METEOR_LIFE] = [9, 0.8];
/** What belongs to the picture of a place when nothing moves. All else changes the paint, which is finished without it. */
const STILL: ReadonlySet<string> = new Set(['halo', 'trail', 'birds', 'flame', 'plume', 'column', 'ripples', 'twinkle']);
/** Turns a minute of the light on the inmost ring of a dial. */
const LIGHT_TURN = 8.5;
/** A patch that goes at its own pace and has no source that sends out light. */
const CALM = { speed: 1, surge: [-1, 0], level: 0 } as const;

/** Whether a layer has a place in a map on which nothing moves. */
const standsStill = (layer: Living) => STILL.has(layer.kind === 'patch' ? layer.look : layer.kind) && !('chase' in layer && layer.chase);

/** Where the stars of a path stand. */
const nodesOf = (path: Path): readonly Point[] => ('points' in path ? path.points : samplesOf(path).filter((_, index) => index % 16 === 8).map(({ x, y }) => [x, y]));

/** The stars of a trail or a patch: each its spot from the origin, its width and a number of its own. */
function starsOf(layer: Trail | Patch, index: number): Readonly<{ origin: Point; stars: readonly (readonly number[])[] }> {
  if (layer.kind === 'trail') {
    const nodes = nodesOf(layer.path);
    const [origin] = nodes;
    return { origin, stars: nodes.map(([x, y], node) => [x - origin[0], y - origin[1], layer.stars * (0.7 + 0.6 * chance(index, node, 1)), chance(index, node, 2)]) };
  }
  const { at, size: [across, up], stars: painted, chase } = layer;
  if (painted) {
    return { origin: at, stars: painted.map(([x, y], each) => [x - at[0], y - at[1], ...(chase ? [POST, each] : [1.4 + 2.6 * (1 - each / painted.length) ** 2, chance(index, each, 4)])]) };
  }
  return { origin: at, stars: Array.from({ length: Math.round(Math.min(160, 40 + (across * up) / 160)) }, (_, each) => {
    const [turn, out] = [chance(index, each, 1) * TURN, Math.sqrt(chance(index, each, 2)) / 2];
    // Few are large.
    return [Math.cos(turn) * out * across, Math.sin(turn) * out * up, 0.9 + 3.6 * chance(index, each, 3) ** 5, chance(index, each, 4)];
  }) };
}

/** When the source of a layer sent out light. What has no source stays without. */
const surging = (surge: Surge | undefined, clock: number, before?: number) => (surge ? surgeAt(surge, clock, before) : CALM.surge);

/** Draws every living layer over the finished scene, and the weather over them. With `still` nothing moves by itself, so what only exists in motion stays away. */
export function createLivingLayers(device: Pick<Device, 'mesh' | 'ready'>, textures: Surroundings, living: readonly Living[], still: boolean, show: Pictures['show']): LivingLayers {
  const seeds = seedsOf(SEEDS, 1);
  const corners = device.mesh({ row: 'corner', data: QUAD });
  const motes = { spark: device.mesh({ row: 'corner', data: QUAD }, seeds), sheet: device.mesh({ row: 'corner', data: gridOf(4, 6) }, seeds) };
  /** A band and a bolt that are another at every moment. */
  const [streak, bolt] = [device.mesh({ row: 'ribbon' }), device.mesh({ row: 'stroke' })];

  const put = <Name extends Inked>({ draw, amount }: Brush, pipeline: Name, mesh: Mesh, { hue, second = hue, strength = 1, seed = 0 }: Ink, own: Own<Name>, extra?: Pick<DrawCall<Name>, 'count' | 'stream'>) => {
    // TypeScript cannot tell that the two parts make up the whole again.
    const numbers = { hue, second, amount, strength, seed, ...own } as Numbers<Name>;
    draw({ pipeline, mesh, textures, numbers, count: extra?.count, stream: extra?.stream });
  };
  const panel = <Name extends Panel>(brush: Brush, pipeline: Name, ink: Ink, [x, y]: Point, halfWidth: number, halfHeight: number, own: Omit<Own<Name>, 'area' | 'lean'>, tilt = 0) => {
    put(brush, pipeline, corners, ink, { area: [x, y, halfWidth, halfHeight], lean: [Math.cos(tilt), Math.sin(tilt)], ...own } as Own<Name>);
  };
  /** Lines that never change, as bands around them. */
  const ribbons = (lines: readonly (readonly Sample[])[]) => {
    const [[{ x, y }]] = lines;
    const origin: Point = [x, y];
    return { origin, mesh: device.mesh({ row: 'ribbon', data: joined(lines.map((samples) => ribbonOf(samples, origin))) }) };
  };

  function haloPainter(layer: Halo): Painter {
    const { mesh, origin } = ribbons([samplesOf({ form: 'ellipse', at: layer.at, radius: layer.radius, squash: layer.squash })]);
    return (brush) => {
      const { look: { detail, scale }, clock } = brush.frame;
      const thick = Math.max(0.8 * detail, layer.radius * 0.0045 * scale);
      put(brush, 'halo', mesh, layer, { origin: brush.on(origin), width: thick, reach: thick * 9 + 5 * detail, phase: (clock * layer.turn) / 60 });
    };
  }

  function dialPainter(layer: Dial): Painter {
    const { rings, turn, beam, surge, runes = 0 } = layer;
    const [east, north, across, up] = rings[rings.length - 1];
    const all = Array.from({ length: DIAL_RINGS }, (_, index) => rings[index] ?? [east, north, 0, 0]);
    return (brush) => {
      const { look: { scale }, clock } = brush.frame;
      panel(brush, 'dial', layer, brush.on([east, north]), across * scale, up * scale, {
        rings: all.flatMap(([x, y, a, b]) => [(x - east) * scale, (y - north) * scale, a * scale, b * scale]),
        // The light goes round faster than the rings, and against the ring next to it as well.
        turns: all.flatMap((_, index) => [...[index < rings.length - 1 ? turn : 0, LIGHT_TURN].map((each) => (((clock * each) / 60) * (-0.78) ** index) % 1), 0, 0]),
        beam: [beam.east - east, beam.half, beam.foot - north, beam.top - north].map((value) => value * scale),
        surge: surging(surge, clock), runes,
      });
    };
  }

  function starPainter(layer: Trail | Patch, index: number): Painter {
    const { origin, stars } = starsOf(layer, index);
    const mesh = device.mesh({ row: 'corner', data: QUAD }, { row: 'star', data: joined(stars) });
    const chase = 'chase' in layer && layer.chase ? [layer.chase, stars.length] : [0, 0];
    return (brush) => { put(brush, 'star', mesh, layer, { origin: brush.on(origin), chase }); };
  }

  function trailPainter(layer: Trail, index: number): Painter {
    const { path, lights, speed, tail, width, line } = layer;
    const samples = samplesOf(path);
    const span = lengthOf(samples);
    const { mesh, origin } = ribbons([samples]);
    const round = path.form === 'ellipse';
    // The lights of a ring come round again; along any other path new ones follow each other for a long time.
    const row = round ? Math.max(lights, 1) : 997;
    const paintStars = starPainter(layer, index);
    return (brush) => {
      const { look: { detail, scale }, clock } = brush.frame;
      const thick = width * scale;
      put(brush, 'trail', mesh, layer, { origin: brush.on(origin), span, width: thick, reach: thick * 5 + 7 * detail, line, lights, row, tail, phase: ((clock * speed * lights) / span) % row, ends: round ? 0 : 0.08 });
      paintStars(brush);
    };
  }

  function veinPainter(layer: Vein): Painter {
    const { gap, tail, speed, width, surge, halo, body = 0, loose = false, hushed } = layer;
    const lines = linesOf(layer);
    const [line, air] = [ribbons(lines), ribbons(lines.map((each) => airOf(each, 2 * (halo ?? width / 2))))];
    return (brush) => {
      const { look: { scale }, clock, awake } = brush.frame;
      const lit = { ...brush, amount: brush.amount * (1 - (hushed?.(awake) ?? 0)) };
      if (lit.amount === 0) return;
      const thick = (width / 2) * scale;
      const [wide, bright] = halo === undefined ? [thick / 1.48, 0.4] : [halo * scale, 0.75];
      // The row of lights repeats after so many of them, which keeps the number short.
      const lights = { width: thick, gap, tail, loose: Number(loose), speed, surges: [...surging(surge, clock), ...surging(surge, clock, 1)], phase: ((clock * speed) / gap) % 97 };
      put(lit, 'air', air.mesh, layer, { ...lights, origin: brush.on(air.origin), reach: wide * 2, halo: [wide, bright] });
      put(lit, 'vein', line.mesh, layer, { ...lights, origin: brush.on(line.origin), reach: thick * 1.7, body });
    };
  }

  function firePainter(layer: Fire): Painter {
    const [origin] = layer.skyline;
    const mesh = device.mesh({ row: 'ribbon', data: curtainOf(layer, origin) });
    return (brush) => { put(brush, 'fire', mesh, layer, { origin: brush.on(origin), reach: (layer.height / 2) * brush.frame.look.scale }); };
  }

  const stormPainter = (storm: Storm): Painter => (brush) => {
    const { at, hue, source } = storm;
    const { look: { scale }, clock } = brush.frame;
    // It holds its breath before it strikes, and is spent after.
    if (source !== undefined) panel(brush, 'cast', { hue }, brush.on(at), source * scale, source * scale, { ...CALM, level: 2.6 * chargeAt(storm, clock) ** 2 });
    for (const strike of brush.strikes) if (strike.storm === storm) paintStrike(brush, strike);
  };

  /** The bolts that burn, by the seeds of their strikes: a bolt keeps its shape until it has died away. */
  const shapes = new Map<number, Readonly<{ joints: readonly Point[]; stream: Float32Array }>>();
  function shapeOf(strike: Strike) {
    let shape = shapes.get(strike.seed);
    if (!shape) {
      const channels = boltOf(strike);
      const [{ points }] = channels;
      shape = { joints: Array.from({ length: JOINTS }, (_, joint) => points[Math.round((joint / (JOINTS - 1)) * (points.length - 1))]), stream: forkedOf(channels) };
      shapes.set(strike.seed, shape);
    }
    return shape;
  }

  function paintStrike(brush: Brush, strike: Strike) {
    const { storm: { at, hue, strength, wild = false } } = strike;
    const { detail, ratio, scale } = brush.frame.look;
    const lit = { hue, strength: flare(strike) * strength, seed: strike.seed % 97 };
    const { joints, stream } = shapeOf(strike);
    const [first, middle, last] = [joints[0], joints[(JOINTS - 1) / 2], joints[JOINTS - 1]];
    const reach = Math.hypot(last[0] - first[0], last[1] - first[1]) * scale;
    const half = reach * 0.8 + 60 * detail;
    // A short arc is too small a lamp to light the air as far as a bolt does.
    panel(brush, 'glare', { ...lit, strength: lit.strength * Math.min(1, 0.3 + reach / (320 * ratio)) }, brush.on([at[0] + middle[0], at[1] + middle[1]]), half, half, {
      cloudy: wild ? 0 : 1, joints: joints.flatMap(([x, y]) => [(x - middle[0]) * scale, (y - middle[1]) * scale, 0, 0]),
    });
    put(brush, 'bolt', bolt, lit, { origin: brush.on(at), width: clamp(reach / 160, 1.1 * detail, 3.4 * detail), struck: strike.age / 0.045 + 0.1 }, { stream });
  }

  function patchPainter(layer: Patch, index: number): Painter {
    const { look: kind, at, size: [across, up], speed = 1, surge } = layer;
    if (kind === 'twinkle') {
      const paintStars = starPainter(layer, index);
      if (still || layer.chase) return paintStars;
      return (brush) => {
        paintStars(brush);
        paintMeteor(brush, layer, index);
      };
    }
    const spot: Point = [at[0] + (kind === 'plume' ? (across / 2) * PLUME_FOOT : 0), at[1] + (lies(layer) ? 0 : up / 2)];
    const spread = kind === 'jet' ? JET_SPREAD : 1;
    return (brush) => {
      const { look: { scale }, clock } = brush.frame;
      const [since, power] = surging(surge, clock);
      const level = 1.7 * power * smooth(since / 0.15) * Math.exp(-Math.max(since, 0) / (surge?.fade ?? 0.7));
      panel(brush, kind, layer, brush.on(spot), (across / 2) * scale * spread, (up / 2) * scale, { speed, surge: [since, power], level });
    };
  }

  /** Now and then a star falls from a field, each time from another spot. */
  function paintMeteor(brush: Brush, layer: Patch, index: number) {
    const { at, size: [across, up] } = layer;
    const { look: { detail, scale }, clock } = brush.frame;
    const beats = clock / METEOR_BEAT + chance(index, 1);
    const beat = Math.floor(beats);
    const age = (beats - beat - 0.8 * chance(index, beat, 2)) * METEOR_BEAT;
    if (age < 0 || age > METEOR_LIFE) return;
    const lean = -0.35 - 0.5 * chance(index, beat, 3) - (chance(index, beat, 4) < 0.5 ? Math.PI / 2 : 0);
    const fallen = across * (0.35 * age - 0.1);
    const spot = brush.on([at[0] + across * (chance(index, beat, 5) - 0.5) * 0.6 + Math.cos(lean) * fallen, at[1] + up * 0.35 * chance(index, beat, 6) + Math.sin(lean) * fallen]);
    panel({ ...brush, amount: brush.amount * smooth(age / 0.12) * smooth((METEOR_LIFE - age) / 0.45) }, 'meteor', layer, spot, across * 0.09 * scale, 4 * detail, {}, lean);
  }

  function processionPainter(layer: Procession): Painter {
    const marching = processionOf(layer);
    return (brush) => {
      const { look: { scale }, clock } = brush.frame;
      for (const { at, height, shown, seed } of marching(clock)) {
        if (shown === 0) continue;
        const [ink, dimmed] = [{ ...layer, seed }, { ...brush, amount: brush.amount * shown }];
        // A flame lights what it passes.
        if (layer.look === 'flame') panel(dimmed, 'cast', ink, brush.on([at[0], at[1] - height * 0.4]), height * 1.4 * scale, height * 0.8 * scale, { ...CALM, speed: 2, level: 0.5 });
        panel(dimmed, layer.look, ink, brush.on(at), height * 0.36 * scale, (height / 2) * scale, CALM);
      }
    };
  }

  function ghostPainter(layer: Ghosts): Painter {
    const passing = ghostsOf(layer);
    const mesh = device.mesh({ row: 'corner', data: QUAD }, { row: 'ghost' });
    const width = rowLength('ghost');
    let stream: Float32Array | undefined;
    return ({ frame: { clock, now, look }, draw, amount, on }) => {
      const sheet = show(layer.picture, now);
      if (!sheet) return;
      const ghosts = passing(clock - sheet.clock);
      stream ??= new Float32Array(ghosts.length * width);
      for (const [i, { at, size, pose, step, shown }] of ghosts.entries()) {
        const [x, y] = on(at);
        stream.set([x, y, size * look.scale, shown, GHOST_SHEET.rows.indexOf(pose), step], i * width);
      }
      draw({
        pipeline: 'ghosts', mesh, stream, textures: { picture: sheet.texture, grainMap: textures.grainMap, motion: textures.motion },
        numbers: { opacity: amount * paintOpacity(now - sheet.since) },
      });
    };
  }

  function flightPainter(layer: Flight): Painter {
    const measured = layer.turns.map((together) => together.map((way) => milesOf(way, layer.speed)));
    return (brush) => {
      const { look: { scale }, clock } = brush.frame;
      for (const { turn, since } of turnsAt(layer, clock)) {
        for (const miles of measured[turn]) {
          const whole = miles[miles.length - 1].when;
          const when = since + whole / 2;
          // It comes out of the mist, or from behind a peak, and is gone in the same way.
          const shown = smooth(when / 0.3) * smooth((whole - when) / 0.3);
          if (shown === 0) continue;
          const flown = flownBy(miles, when, layer.length, STREAK);
          const [, tip, hilt] = flown;
          const long = Math.hypot(tip.x - hilt.x, tip.y - hilt.y);
          put({ ...brush, amount: brush.amount * shown }, layer.look, streak, layer, {
            origin: brush.on([tip.x, tip.y]), reach: long * 0.8 * scale, blade: long * scale, way: [(tip.x - hilt.x) / long, (tip.y - hilt.y) / long],
          }, { stream: ribbonOf(flown, [tip.x, tip.y]) });
        }
      }
    };
  }

  /** Integrate the change of speed so the airborne sand turns without jumping. */
  let [rewound, carried] = [0, 0];

  /** Motes that fill the screen, or keep within `radius` pixels of a spot. */
  function paintMotes(brush: Brush, { shape, hue, second, speed, size, sway = 0, spin = 0, solid = 0, soft = 0, count: most }: Motes, sweep: number, [x, y]: Point = [0, 0], radius = 0, index = 0) {
    const { look: { width, height, ratio, detail }, clock, pan } = brush.frame;
    const [pipeline, number] = SHAPES[shape];
    let count = Math.min(most, SEEDS);
    let pixels = size * ratio;
    if (radius > 0) {
      // A place's swarm thins with its area on screen and shrinks with the ground.
      const spread = radius / 200;
      const share = Math.min(1, spread / ratio);
      count = Math.round(count * share * share);
      if (count === 0) return;
      // What passes close by may not fill a phone.
      const room = Math.min(1, Math.min(width, height) / (700 * ratio));
      pixels = size * room * clamp(spread, 0.5 * detail, detail);
    }
    const drift = shape === 'sand' ? carried : 0;
    put(brush, pipeline, motes[pipeline], { hue, second }, {
      // Each swarm lives at a time of its own, or two that stand side by side would fly in step.
      time: clock + index * 37.3 - (shape === 'sand' ? rewound : 0), around: [x, y, radius],
      pan: [(pan[0] + drift * SWEEP[0]) * ratio, (-pan[1] + drift * SWEEP[1]) * ratio],
      speed, size: pixels, sway, spin, solid, soft, drawn: DRAWN[shape] ?? 0, shape: number, sweep,
    }, { count });
  }
  const swarmPainter = (layer: Swarm, index: number): Painter => (brush) => { paintMotes(brush, layer, 0, brush.on(layer.at, layer.depth), layer.radius * brush.frame.look.scale, index); };

  const birdPainter = ({ at, radius, squash, count, hue, minutes, size }: Birds): Painter => (brush) => {
    const { look: { scale }, clock } = brush.frame;
    put(brush, 'bird', motes.spark, { hue }, { around: [...brush.on(at), radius * scale], squash, turn: (clock / minutes / 60) % 1, way: minutes < 0 ? -1 : 1, size: size * scale }, { count });
  };

  function painterOf(layer: Living, index: number): Painter {
    switch (layer.kind) {
      case 'halo': return haloPainter(layer);
      case 'dial': return dialPainter(layer);
      case 'trail': return trailPainter(layer, index);
      case 'vein': return veinPainter(layer);
      case 'fire': return firePainter(layer);
      case 'storm': return stormPainter(layer);
      case 'patch': return patchPainter(layer, index);
      case 'procession': return processionPainter(layer);
      case 'ghosts': return ghostPainter(layer);
      case 'flight': return flightPainter(layer);
      case 'motes': return swarmPainter(layer, index);
      case 'birds': return birdPainter(layer);
    }
  }

  const layers = living.flatMap((layer, index) => {
    if (still && !standsStill(layer)) return [];
    const { at, radius } = reachOf(layer);
    let painter: Painter | undefined;
    const prepare = () => painter ??= painterOf(layer, index);
    const picture = 'picture' in layer ? layer.picture : undefined;
    return [{ index, at, radius, picture, gauge: gaugeOf(layer), carried: still ? undefined : carrierOf(at)?.move, prepare, paint: (brush: Brush) => { prepare()(brush); } }];
  });
  const layersIn = latest((look: Look) => {
    const shown: Readonly<{ layer: (typeof layers)[number]; amount: number; size: number }>[] = [];
    for (const layer of layers) {
      const half = layer.radius * look.scale;
      const amount = presence(layer.gauge * look.scale);
      if (amount > 0.004 && touches(look, look.on(layer.at), half)) shown.push({ layer, amount, size: half * amount });
    }
    const visible = shown.sort((a, b) => b.size - a.size).slice(0, MOST).sort((a, b) => a.layer.index - b.layer.index);
    const pictures: Picture[] = [];
    for (const { layer } of visible) if (layer.picture) pictures.push(layer.picture);
    return { visible, pictures };
  });
  const brushOf = (draw: Draw, frame: LayerFrame, amount: number, strikes: readonly Strike[], [aside, up]: Point = [0, 0]): Brush => {
    const { view, width, height, scale } = frame.look;
    return {
      draw, frame, amount, strikes,
      on: ([east, north], depth = 0) => [width / 2 + ((east - view.east) * (1 + depth) + aside) * scale, height / 2 + ((north - view.north) * (1 + depth) + up) * scale],
    };
  };

  const walk = createWalk();
  let footprints: Mesh | undefined;
  function paintFootprints(draw: Draw, frame: LayerFrame) {
    const { view, scale, on } = frame.look;
    const tracks = walk(view.east, view.north, scale, frame.seconds, frame.moving);
    if (!tracks) return;
    if (!footprints) {
      // Compile during the pause, so a cold pipeline cannot swallow the first step.
      device.ready('footprints');
      footprints = device.mesh({ row: 'corner', data: QUAD }, { row: 'footprint', data: joined(STEPS) });
    }
    if (tracks.since < 0) return;
    const { gust, ...numbers } = tracks;
    draw({ pipeline: 'footprints', mesh: footprints, textures, numbers: { origin: on(CLIFF), ...numbers } });
    if (gust > .01) paintMotes(brushOf(draw, frame, gust, []), FLURRY, 0);
  }

  return {
    pictures: (look) => layersIn(look).pictures,
    *prepare() {
      for (const { prepare, picture } of layers) {
        // The first frame in sight can prepare these while the picture is on its way.
        if (picture) continue;
        prepare();
        yield;
      }
    },
    paint(draw, frame, strikes) {
      for (const seed of shapes.keys()) if (!strikes.some((strike) => strike.seed === seed)) shapes.delete(seed);
      for (const { layer: { carried, paint }, amount } of layersIn(frame.look).visible) paint(brushOf(draw, frame, amount, strikes, carried?.(frame.clock)));
    },
    weather(draw, frame, headwind, sweep) {
      if (still) return;
      paintFootprints(draw, frame);
      // Give up the ordinary drift at the same rate at which the stroke takes the grains along.
      rewound += (2 * headwind * (1 - sweep) + sweep) * frame.seconds;
      carried += sweep * DUST_SPEED * frame.seconds;
      const { view, level } = frame.look;
      const thick = smooth((level - 2.2) / 1.8) * 0.85;
      for (const { motes: falling, amount } of weatherAt(view.east, view.north)) {
        const turn = falling.shape === 'sand' ? sweep : 0;
        const visible = Math.max(thick, turn) * amount;
        if (visible > .01) paintMotes(brushOf(draw, frame, visible, []), falling, turn);
      }
    },
  };
}
