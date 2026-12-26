import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { DRAGON_PICTURES } from '../art/index';
import { WONDERS } from '../art/wonders';
import { weatherAt } from '../life/atmosphere';
import { carrierOf } from '../life/isles';
import {
  flownBy, gaugeOf, lengthOf, lies, milesOf, presence, processionOf, reachOf, samplesOf, surgeAt, turnsAt,
  type Asleep, type Birds, type Dial, type Fire, type Flight, type Halo, type Hue, type Living, type Motes, type Patch, type Path, type Procession, type Sample, type Storm, type Surge, type Swarm, type Trail, type Vein,
} from '../life/living';
import { boltOf, chargeAt, flare, strikesAt, type Strike } from '../life/storm';
import { glimmerAt, lateAlong, WAKING } from '../life/wonders';
import { chance, clamp, smooth, TURN } from '../math';
import { DIAL_RINGS, JET_SPREAD, JOINTS, PLUME_FOOT, SHAPES, STREAK } from './contract';
import type { Device, Mesh, Texture } from './device';
import { createEased, EASE } from './eased';
import { latest, touches, type Frame, type Look } from './look';
import { gridOf, joined, QUAD } from './meshes';
import type { Pictures } from './pictures';
import type { Numbers, Pipeline, Reads } from './pipelines';
import type { Draw } from './recorder';
import { airOf, curtainOf, flamesOf, forkedOf, linesOf, ribbonOf } from './ribbons';

type LayerFrame = Pick<Frame, 'look' | 'now' | 'clock' | 'pan' | 'pointed' | 'woken'>;

export type LivingLayers = Readonly<{
  /** Makes the layers ready before they first show, one in each step. */
  prepare(): Generator<undefined, void, undefined>;
  /** Draws the layers of the places in view, in the order they are listed. */
  paint(draw: Draw, frame: LayerFrame): void;
  /** Draws what falls or drifts before all of them. */
  weather(draw: Draw, frame: LayerFrame): void;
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
type Panel = { [Name in Inked]: Numbers<Name> extends Readonly<{ lean: unknown }> ? Name : never }[Inked];
/** What a pipeline reads beside its ink. */
type Own<Name extends Inked> = Omit<Numbers<Name>, keyof Numbers<'meteor'> & ('hue' | 'second' | 'amount' | 'strength' | 'seed')>;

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
/** Milliseconds in which the fire in the eyes of a wonder comes and goes, and in which its light on the bones does. */
const [FIRE_MS, GLOW_MS] = [[260, 1900], [1100, 3400]] as const;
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
export function createLivingLayers(device: Pick<Device, 'mesh'>, textures: Readonly<{
  /** Four fields of soft noise that repeat, one per channel. */
  grainMap: Texture;
  /** The painting as it lies on the screen, with what was cut out of it where that is now, and its coarser levels. */
  scene: Texture;
  /** How much mist hangs over each spot of the screen, and nothing where something stands. */
  air: Texture;
  /** What stands before the mist, to the pixel. */
  front: Texture;
}>, living: readonly Living[], still: boolean, { show }: Pick<Pictures, 'show'>): LivingLayers {
  const seeds = { row: 'seed', data: Float32Array.from({ length: SEEDS * 4 }, (_, index) => chance(index, 1)) } as const;
  const corners = device.mesh({ row: 'corner', data: QUAD });
  const motes = { spark: device.mesh({ row: 'corner', data: QUAD }, seeds), sheet: device.mesh({ row: 'corner', data: gridOf(4, 6) }, seeds) };
  /** A band and a bolt that are another at every moment. */
  const [streak, bolt] = [device.mesh({ row: 'ribbon' }), device.mesh({ row: 'stroke' })];

  const put = <Name extends Inked>({ draw, amount }: Brush, pipeline: Name, mesh: Mesh, { hue, second = hue, strength = 1, seed = 0 }: Ink, own: Own<Name>, { picture, ...more }: Readonly<{ stream?: Float32Array; count?: number; picture?: Texture }> = {}) => {
    // TypeScript cannot tell that the two parts make up the whole again.
    draw({ pipeline, mesh, textures: { ...textures, picture } as unknown as Readonly<Record<Reads<Name>, Texture>>, numbers: { hue, second, amount, strength, seed, ...own } as unknown as Numbers<Name>, ...more });
  };
  const panel = <Name extends Panel>(brush: Brush, pipeline: Name, ink: Ink, [x, y]: Point, halfWidth: number, halfHeight: number, own: Omit<Own<Name>, 'area' | 'lean'>, tilt = 0) => {
    put(brush, pipeline, corners, ink, { area: [x, y, halfWidth, halfHeight], lean: [Math.cos(tilt), Math.sin(tilt)], ...own } as unknown as Own<Name>);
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
    const { gap, tail, speed, width, surge, halo, body = 0, loose = false } = layer;
    const lines = linesOf(layer);
    const [line, air] = [ribbons(lines), ribbons(lines.map((each) => airOf(each, 2 * (halo ?? width / 2))))];
    return (brush) => {
      const { look: { scale }, clock } = brush.frame;
      const thick = (width / 2) * scale;
      const [wide, bright] = halo === undefined ? [thick / 1.48, 0.4] : [halo * scale, 0.75];
      // The row of lights repeats after so many of them, which keeps the number short.
      const lights = { width: thick, gap, tail, loose: Number(loose), speed, surges: [...surging(surge, clock), ...surging(surge, clock, 1)], phase: ((clock * speed) / gap) % 97 };
      put(brush, 'air', air.mesh, layer, { ...lights, origin: brush.on(air.origin), reach: wide * 2, halo: [wide, bright] });
      put(brush, 'vein', line.mesh, layer, { ...lights, origin: brush.on(line.origin), reach: thick * 1.7, body });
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

  /** Motes that fill the screen, or keep within `radius` pixels of a spot. */
  function paintMotes(brush: Brush, { shape, hue, second, speed, size, sway = 0, spin = 0, solid = 0, soft = 0, count: most }: Motes, [x, y]: Point = [0, 0], radius = 0, index = 0) {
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
    put(brush, pipeline, motes[pipeline], { hue, second }, {
      // Each swarm lives at a time of its own, or two that stand side by side would fly in step.
      time: clock + index * 37.3, around: [x, y, radius], pan: [pan[0] * ratio, -pan[1] * ratio], speed, size: pixels, sway, spin, solid, soft, drawn: DRAWN[shape] ?? 0, shape: number,
    }, { count });
  }
  const swarmPainter = (layer: Swarm, index: number): Painter => (brush) => { paintMotes(brush, layer, brush.on(layer.at, layer.depth), layer.radius * brush.frame.look.scale, index); };

  const birdPainter = ({ at, radius, squash, count, hue, minutes, size }: Birds): Painter => (brush) => {
    const { look: { scale }, clock } = brush.frame;
    put(brush, 'bird', motes.spark, { hue }, { around: [...brush.on(at), radius * scale], squash, turn: (clock / minutes / 60) % 1, way: minutes < 0 ? -1 : 1, size: size * scale }, { count });
  };

  function wonderPainter({ wonder }: Asleep): Painter {
    const { fire, glow, body, eye, spine, ridges } = WONDERS[wonder];
    const flames = device.mesh({ row: 'flame', data: flamesOf(ridges, lateAlong(spine), eye) });
    const [burning, glowing] = [createEased(), createEased()];
    let [caught, burnt] = [0, 0];
    return (brush) => {
      const { draw, amount, on, frame: { look: { scale }, now, clock, woken, pointed } } = brush;
      const since = clock - (woken.get(wonder) ?? -Infinity);
      const wakes = pointed === wonder || since < WAKING.dims;
      const [burns, glows] = ([[burning, FIRE_MS], [glowing, GLOW_MS]] as const).map(([eased, [comes, goes]]) => eased(Number(wakes), now, wakes ? [comes, EASE.out] : [goes, EASE.soft]));
      const lay = (name: keyof typeof DRAGON_PICTURES, [west, south, east, north]: Extent) => {
        const picture = show(DRAGON_PICTURES[name], now);
        return picture && { amount: amount * smooth((now - picture.since) / 300), area: [...on([west, north]), (east - west) * scale, (south - north) * scale], textures: { ...textures, picture: picture.texture } };
      };
      if (since < WAKING.sleeps) {
        const [light, small] = [lay('embers', body), lay('flames', body)];
        if (light) draw({ pipeline: 'embers', mesh: corners, textures: light.textures, numbers: { amount: light.amount, area: light.area, since } });
        if (small) draw({ pipeline: 'flames', mesh: flames, textures: small.textures, numbers: { amount: small.amount, origin: on(eye), since } });
      }
      const [light, crept] = [lay('glow', glow), Math.max(glows, glimmerAt(clock))];
      const [west, south, east, north] = glow;
      if (light && crept > 0.004) draw({ pipeline: 'lit', mesh: corners, textures: light.textures, numbers: { amount: light.amount * Math.min(1, crept * 1.4), area: light.area, eye: [(eye[0] - west) / (east - west), (north - eye[1]) / (north - south)], crept } });
      const blaze = burns > 0.004 && lay('eye', fire);
      // It catches once it can be seen, and one that has not died yet goes on where it is.
      if (burnt < 0.02 || !blaze) caught = clock;
      burnt = burns;
      if (blaze) draw({ pipeline: 'blaze', mesh: corners, textures: blaze.textures, numbers: { amount: blaze.amount, area: blaze.area, age: clock - caught, burns } });
    };
  }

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
      case 'flight': return flightPainter(layer);
      case 'motes': return swarmPainter(layer, index);
      case 'birds': return birdPainter(layer);
      case 'asleep': return wonderPainter(layer);
    }
  }

  const layers = living.flatMap((layer, index) => {
    if (still && !standsStill(layer)) return [];
    const { at, radius } = reachOf(layer);
    let painter: Painter | undefined;
    const prepare = () => painter ??= painterOf(layer, index);
    return [{ index, at, radius, gauge: gaugeOf(layer), carried: still ? undefined : carrierOf(at), prepare, paint: (brush: Brush) => { prepare()(brush); } }];
  });
  const layersIn = latest((look: Look) => {
    const shown: Readonly<{ layer: (typeof layers)[number]; amount: number; size: number }>[] = [];
    for (const layer of layers) {
      const half = layer.radius * look.scale;
      const amount = presence(layer.gauge * look.scale);
      if (amount > 0.004 && touches(look, look.on(layer.at), half)) shown.push({ layer, amount, size: half * amount });
    }
    return shown.sort((a, b) => b.size - a.size).slice(0, MOST).sort((a, b) => a.layer.index - b.layer.index);
  });
  const brushOf = (draw: Draw, frame: LayerFrame, amount: number, strikes: readonly Strike[], [aside, up]: Point = [0, 0]): Brush => {
    const { view, width, height, scale } = frame.look;
    return {
      draw, frame, amount, strikes,
      on: ([east, north], depth = 0) => [width / 2 + ((east - view.east) * (1 + depth) + aside) * scale, height / 2 + ((north - view.north) * (1 + depth) + up) * scale],
    };
  };

  return {
    *prepare() {
      for (const { prepare } of layers) {
        prepare();
        yield;
      }
    },
    paint(draw, frame) {
      const strikes = still ? [] : strikesAt(frame.clock);
      for (const seed of shapes.keys()) if (!strikes.some((strike) => strike.seed === seed)) shapes.delete(seed);
      for (const { layer: { carried, paint }, amount } of layersIn(frame.look)) paint(brushOf(draw, frame, amount, strikes, carried?.(frame.clock)));
    },
    weather(draw, frame) {
      if (still) return;
      const { view, level } = frame.look;
      const thick = smooth((level - 2.2) / 1.8) * 0.85;
      for (const { motes: falling, amount } of weatherAt(view.east, view.north)) if (thick * amount > 0.01) paintMotes(brushOf(draw, frame, thick * amount, []), falling);
    },
  };
}
