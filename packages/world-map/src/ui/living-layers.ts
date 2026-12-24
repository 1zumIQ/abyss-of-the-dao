import { weatherAt } from './atmosphere';
import type { View } from './camera';
import { program, type Program } from './graphics';
import { chance, flownBy, gaugeOf, lengthOf, lies, milesOf, presence, processionAt, reachOf, samplesOf, smooth, surgeAt, turnsAt, type Birds, type Dial, type Fire, type Flight, type Halo, type Hue, type Living, type Mile, type Motes, type Patch, type Path, type Point, type Procession, type Sample, type Storm, type Surge, type Trail, type Vein } from './living';
import { AIR, BOLT, CORE, CURTAIN, DIAL, DIAL_RINGS, FIRE, FURNACE, GLARE, HALO, JET_SPREAD, JOINTS, METEOR, PANEL, PATCHES, PLUME_FOOT, RIBBON, SOUL, STAR, STARS, STREAK, SWORD, TRAIL, VEIN } from './living-shaders';
import { BIRD, BIRDS, SHAPES, SHEET, SHEETS, SPARK, SPARKS } from './mote-shaders';
import { carriedAt } from './cutouts';
import { boltOf, chargeAt, flare, strikesAt, type Channel, type Strike } from './storm';

/** The frame to paint: a view on a canvas of `width` by `height` pixels, `ratio` of them to a CSS pixel. */
type Shot = Readonly<{
  view: View;
  width: number;
  height: number;
  ratio: number;
  clock: number;
  /** Nothing moves by itself, so what only exists in motion stays away. */
  still: boolean;
  /** How far the reader has dragged the scene, in CSS pixels. */
  pan: readonly [x: number, y: number];
}>;

export type LivingLayers = Readonly<{
  /** `above` draws what hangs over all places: their layers lie under it, and the weather falls before it. */
  draw(shot: Shot, above: () => void): void;
}>;

/** Layers drawn at once. The largest go first, so no device pays for what is hardly there. */
const MOST = 64;
const SEEDS = 260;
/** Seconds of its way that a mote draws out behind it. */
const DRAWN: Readonly<Partial<Record<Motes['shape'], number>>> = { ember: 0.22, sand: 0.05, snow: 0.015 };
/** Width in 亿里 of the light on a post. */
const POST = 7.5;
/** Seconds between the moments at which a star field may drop a star, and how long one falls. */
const [METEOR_BEAT, METEOR_LIFE] = [9, 0.8];
const SHEET_CELLS = [4, 6] as const;
/** What belongs to the picture of a place when nothing moves. All else changes the paint, which is finished without it. */
const STILL: ReadonlySet<string> = new Set(['halo', 'trail', 'birds', 'flame', 'plume', 'column', 'ripples', 'twinkle']);
/** Turns a minute of the light on the inmost ring of a dial. */
const LIGHT_TURN = 8.5;

type Run = Readonly<{ first: number; count: number; origin: Point }>;

/** A band of triangles between the two sides of a line. It begins and ends with one that has no area, so that the next band can follow in the same strip. */
const stripOf = (sides: readonly ((side: number) => readonly number[])[]) => [...sides[0](-1), ...sides.flatMap((side) => [...side(-1), ...side(1)]), ...sides[sides.length - 1](1)];

/** The vertices of a ribbon: where it lies from its origin, which way it runs, its side, and what its shader reads along it. */
function ribbonOf(samples: readonly Sample[], [east, north]: Point): number[] {
  const last = samples.length - 1;
  const closed = Math.hypot(samples[0].x - samples[last].x, samples[0].y - samples[last].y) < 1e-6;
  const steps = samples.map(({ x, y }, index) => {
    const before = samples[index - 1] ?? samples[closed ? last - 1 : 0];
    const after = samples[index + 1] ?? samples[closed ? 1 : last];
    const [ax, ay, bx, by] = [x - before.x, y - before.y, after.x - x, after.y - y];
    const run = Math.hypot(after.x - before.x, after.y - before.y);
    // How it bends: the reciprocal of the radius of the turn, positive to the left.
    return { way: [(ax + bx) / run, (ay + by) / run], bend: (2 * (ax * by - ay * bx)) / (Math.hypot(ax, ay) * Math.hypot(bx, by) * run || 1), come: Math.hypot(ax, ay) };
  });
  // A bend leaves its inner side only so much room, and that side narrows no faster than the ribbon runs, or its edge would jump.
  const [right, left] = [-1, 1].map((side) => {
    const rooms = steps.map(({ bend }) => 1 / Math.max(side * bend, 1e-6));
    for (let index = 1; index <= last; index += 1) rooms[index] = Math.min(rooms[index], rooms[index - 1] + steps[index].come);
    for (let index = last; index > 0; index -= 1) rooms[index - 1] = Math.min(rooms[index - 1], rooms[index] + steps[index].come);
    return rooms;
  });
  return stripOf(samples.map(({ x, y, along, front }, index) => (side: number) => [x - east, y - north, ...steps[index].way, side, along, front, (side < 0 ? right : left)[index]]));
}

/** The vertices of a bolt's channels, as wide at their corners as between them. */
function forkedOf(channels: readonly Channel[]): number[] {
  return channels.flatMap(({ points, width, from }) => {
    const last = points.length - 1;
    const sides = points.map((point, index) => {
      const [before, after] = [points[Math.max(0, index - 1)], points[Math.min(last, index + 1)]];
      const run = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1;
      return (side: number) => [...point, (before[1] - after[1]) / run, (after[0] - before[0]) / run, side, from + (1 - from) * (index / last), width];
    });
    return stripOf(sides);
  });
}

/** The line of a vein, measured in 亿里: how far along its lights each point lies, and how far from the nearer end. */
function measured(points: readonly Point[], from: number): Sample[] {
  const samples = samplesOf({ form: 'curve', points });
  const length = lengthOf(samples);
  return samples.map(({ x, y, along }) => ({ x, y, along: from + along * length, front: Math.min(along, 1 - along) * length }));
}

/** The lines of a vein, each with the place in the row of lights at which it starts. */
export function linesOf({ paths, onward, join = 0, gap }: Vein): readonly (readonly Sample[])[] {
  const lines: Sample[][] = [];
  for (const [index, points] of paths.entries()) {
    const [[x, y], before] = [points[0], lines.at(-1)?.at(-1)];
    const away = (sample: Sample) => Math.hypot(sample.x - x, sample.y - y);
    const root = lines.flat().reduce<Sample | undefined>((nearest, sample) => (nearest && away(nearest) <= away(sample) ? nearest : sample), undefined);
    // A line of its own starts at any other place in the row.
    const from = onward && before ? before.along + away(before) : root && away(root) <= join ? root.along : index * gap * 7.3;
    lines.push(measured(points, from));
  }
  return lines;
}

/** The course of the light in the air around a line. It is as smooth as the light is wide, or it would fold over itself in the bends. */
export function airOf(line: readonly Sample[], width: number): readonly Sample[] {
  // Beyond its ends the line goes on as its own mirror image, so it keeps them and leaves them straight.
  const beyond = (end: Sample) => line.filter((sample) => sample !== end && Math.abs(sample.along - end.along) < width)
    .map((sample) => ({ ...sample, x: 2 * end.x - sample.x, y: 2 * end.y - sample.y, along: 2 * end.along - sample.along })).reverse();
  const whole = [...beyond(line[0]), ...line, ...beyond(line[line.length - 1])];
  let first = 0;
  return line.map((sample) => {
    while (whole[first].along <= sample.along - width) first += 1;
    let [x, y, sum] = [0, 0, 0];
    for (let each = first; each < whole.length && whole[each].along < sample.along + width; each += 1) {
      const [before, at, after] = [whole[each - 1] ?? whole[each], whole[each], whole[each + 1] ?? whole[each]];
      // The samples do not lie equally close, so each counts for its stretch of the line.
      const weight = (1 - Math.abs(at.along - sample.along) / width) * (after.along - before.along);
      [x, y, sum] = [x + at.x * weight, y + at.y * weight, sum + weight];
    }
    return { ...sample, x: x / sum, y: y / sum };
  });
}

/** The vertices of a fire: a band that stands on its skyline. Its flames are read from one level, so they do not break where the skyline steps. */
const curtainOf = ({ skyline, height }: Fire, [east, north]: Point) => {
  const [first, last] = [skyline[0][0], skyline[skyline.length - 1][0]];
  return stripOf(skyline.map(([x, y]) => (side: number) => [x - east, y + height / 2 - north, 1, 0, side, x - first, Math.min(x - first, last - x), y - north]));
};

/** Where the stars of a path stand. */
const nodesOf = (path: Path): readonly Point[] => ('points' in path ? path.points : samplesOf(path).filter((_, index) => index % 16 === 8).map(({ x, y }) => [x, y]));

/** Draws every living layer over the finished scene, in the order they are listed, and the weather over them. */
export function createLivingLayers({ gl, grain, painting, air: hangs, front, living }: Readonly<{
  gl: WebGL2RenderingContext;
  /** Four fields of soft noise that repeat, one per channel. */
  grain: WebGLTexture;
  /** The painting as it lies on the screen, with what was cut out of it where that is now, and its coarser levels. */
  painting: WebGLTexture;
  /** How much mist hangs over each spot of the screen, and nothing where something stands. */
  air: WebGLTexture;
  /** What stands before the mist, to the pixel. */
  front: WebGLTexture;
  living: readonly Living[];
}>): LivingLayers {
  const compiled = <Look extends string>(vertex: string, looks: Readonly<Record<Look, string>>) => (
    Object.fromEntries(Object.entries<string>(looks).map(([look, fragment]) => [look, program(gl, vertex, fragment)])) as Record<Look, Program>
  );
  const patches = compiled(PANEL, PATCHES);
  const { dial, meteor, glare, soul } = compiled(PANEL, { dial: DIAL, meteor: METEOR, glare: GLARE, soul: SOUL });
  const { trail, vein, air, halo, sword, furnace } = compiled(RIBBON, { trail: TRAIL, vein: VEIN, air: AIR, halo: HALO, sword: SWORD, furnace: FURNACE });
  const { fire } = compiled(CURTAIN, { fire: FIRE });
  const [star, bolt, spark, sheet, bird] = [program(gl, STARS, STAR), program(gl, BOLT, CORE), program(gl, SPARKS, SPARK), program(gl, SHEETS, SHEET), program(gl, BIRDS, BIRD)];

  /** A vertex array over numbers that hold one attribute after another. */
  const vertices = (data: readonly number[], sizes: readonly number[]) => {
    const [array, buffer] = [gl.createVertexArray(), gl.createBuffer()];
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    let offset = 0;
    for (const [index, size] of sizes.entries()) {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, size, gl.FLOAT, false, sizes.reduce((sum, each) => sum + each) * 4, offset);
      offset += size * 4;
    }
    return { array, buffer };
  };
  const seeds = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, seeds);
  gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from({ length: SEEDS * 4 }, (_, index) => chance(index, 1)), gl.STATIC_DRAW);
  /** A small mesh that is drawn once for every seed. */
  const seeded = (mesh: readonly number[]) => {
    const { array } = vertices(mesh, [2]);
    gl.bindBuffer(gl.ARRAY_BUFFER, seeds);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);
    return { array, count: mesh.length / 2 };
  };
  const quad = [0, 0, 1, 0, 0, 1, 1, 1];
  const [corners, spots] = [vertices(quad, [2]).array, seeded(quad)];
  const [columns, rows] = SHEET_CELLS;
  const cloth = seeded(Array.from({ length: rows }, (_, row) => {
    const strip = Array.from({ length: columns + 1 }, (__, column) => [column / columns, row / rows, column / columns, (row + 1) / rows]);
    return [0, row / rows, ...strip.flat(), 1, (row + 1) / rows];
  }).flat());
  const [strokes, streaks] = [vertices([], [4, 3]), vertices([], [4, 4])];

  // Paths and star fields never change, so their vertices are laid down once: a star is its spot, its width and a number of its own.
  const [ribbons, airs, stars, flights] = [new Map<Living, Run & { span: number }>(), new Map<Living, Run>(), new Map<Living, Run>(), new Map<Living, readonly (readonly Mile[])[][]>()];
  const [ribbonData, starData]: [number[], number[]] = [[], []];
  const put = (origin: Point, data: readonly number[]): Run => {
    const run = { first: ribbonData.length / 8, count: data.length / 8, origin };
    for (const value of data) ribbonData.push(value);
    return run;
  };
  const lay = (...lines: readonly (readonly Sample[])[]) => {
    const [[{ x, y }]] = lines;
    return { ...put([x, y], lines.flatMap((samples) => ribbonOf(samples, [x, y]))), span: lengthOf(lines[0]) };
  };
  for (const [index, layer] of living.entries()) {
    if (layer.kind === 'halo') ribbons.set(layer, lay(samplesOf({ form: 'ellipse', at: layer.at, radius: layer.radius, squash: layer.squash })));
    if (layer.kind === 'vein') {
      const lines = linesOf(layer);
      ribbons.set(layer, lay(...lines));
      airs.set(layer, lay(...lines.map((line) => airOf(line, 2 * (layer.halo ?? layer.width / 2)))));
    }
    if (layer.kind === 'flight') flights.set(layer, layer.turns.map((together) => together.map((way) => milesOf(way, layer.speed))));
    if (layer.kind === 'fire') ribbons.set(layer, { ...put(layer.skyline[0], curtainOf(layer, layer.skyline[0])), span: 0 });
    if (layer.kind === 'trail') {
      ribbons.set(layer, lay(samplesOf(layer.path)));
      const { stars: size, path } = layer;
      const nodes = nodesOf(path);
      const [origin] = nodes;
      stars.set(layer, { first: starData.length / 4, count: nodes.length, origin });
      for (const [node, [x, y]] of nodes.entries()) starData.push(x - origin[0], y - origin[1], size * (0.7 + 0.6 * chance(index, node, 1)), chance(index, node, 2));
    }
    if (layer.kind === 'patch' && layer.look === 'twinkle') {
      const [across, up] = layer.size;
      const painted = layer.stars ?? [];
      const count = painted.length || Math.round(Math.min(160, 40 + (across * up) / 160));
      stars.set(layer, { first: starData.length / 4, count, origin: layer.at });
      for (const [each, [x, y]] of painted.entries()) starData.push(x - layer.at[0], y - layer.at[1], ...(layer.chase ? [POST, each] : [1.4 + 2.6 * (1 - each / count) ** 2, chance(index, each, 4)]));
      for (let each = painted.length; each < count; each += 1) {
        const [turn, out] = [chance(index, each, 1) * Math.PI * 2, Math.sqrt(chance(index, each, 2)) / 2];
        // Few are large.
        starData.push(Math.cos(turn) * out * across, Math.sin(turn) * out * up, 0.9 + 3.6 * chance(index, each, 3) ** 5, chance(index, each, 4));
      }
    }
  }
  const [ribbonArray, starArray] = [vertices(ribbonData, [4, 4]).array, vertices(starData, [4]).array];
  const reaches = living.map((layer) => ({ layer, gauge: gaugeOf(layer), ...reachOf(layer) }));

  function paint({ view, width, height, ratio, clock, still, pan }: Shot, above: () => void) {
    const scale = view.scale * ratio;
    const level = Math.log2(scale / 0.08);
    /** How far in pixels the layer at hand has been carried by what floats there. */
    let ride: Point = [0, 0];
    /** Where a spot is on the canvas, or something `depth` nearer than it. */
    const on = ([east, north]: Point, depth = 0): Point => [width / 2 + (east - view.east) * scale * (1 + depth) + ride[0], height / 2 + (north - view.north) * scale * (1 + depth) + ride[1]];

    const set = (used: Program, values: Readonly<Record<string, number | readonly number[]>>) => {
      for (const [name, value] of Object.entries(values)) {
        const place = used.at(name);
        if (typeof value === 'number') gl.uniform1f(place, value);
        else if (value.length === 2) gl.uniform2fv(place, value);
        else if (value.length === 3) gl.uniform3fv(place, value);
        else gl.uniform4fv(place, value);
      }
    };
    /** Takes up a program for a layer, once the driver has it ready. */
    const take = (used: Program, { hue, second = hue, strength = 1, seed = 0 }: Readonly<{ hue: Hue; second?: Hue; strength?: number; seed?: number }>, amount: number) => {
      if (!used.ready()) return false;
      used.use();
      set(used, { pixels: [width, height], time: clock, ratio, scale, amount, strength, seed, hue, second });
      gl.uniform1i(used.at('painting'), 1);
      gl.uniform1i(used.at('air'), 2);
      gl.uniform1i(used.at('front'), 3);
      return true;
    };
    const panel = (used: Program, [x, y]: Point, halfWidth: number, halfHeight: number, tilt = 0) => {
      set(used, { area: [x, y, halfWidth, halfHeight], lean: [Math.cos(tilt), Math.sin(tilt)] });
      gl.bindVertexArray(corners);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    /** Seconds since a source sent out light, the last time or the one `before`, and how strongly. What has no source stays without. */
    const surging = (surge: Surge | undefined, before = 0) => {
      if (!surge) return [-1, 0];
      const { since, power } = surgeAt(surge, clock, before);
      return [since, power];
    };

    /** Draws a band along a path, as wide as its look needs it. */
    const along = (used: Program, line: Run | undefined, layer: Halo | Trail | Vein | Fire, amount: number, values: Readonly<Record<string, number | readonly number[]>>) => {
      if (!line || !take(used, layer, amount)) return;
      set(used, { origin: on(line.origin), ...values });
      gl.bindVertexArray(ribbonArray);
      gl.drawArrays(gl.TRIANGLE_STRIP, line.first, line.count);
    };

    function drawHalo(layer: Halo, amount: number) {
      const thick = Math.max(0.8 * ratio, layer.radius * 0.0045 * scale);
      along(halo, ribbons.get(layer), layer, amount, { width: thick, reach: thick * 9 + 5 * ratio, phase: (clock * layer.turn) / 60 });
    }

    function drawDial(layer: Dial, amount: number) {
      if (!take(dial, layer, amount)) return;
      const { rings, turn, beam } = layer;
      const [east, north, across, up] = rings[rings.length - 1];
      gl.uniform4fv(dial.at('rings[0]'), Array.from({ length: DIAL_RINGS }, (_, index) => rings[index] ?? [east, north, 0, 0]).flatMap(([x, y, a, b]) => [x - east, y - north, a, b].map((value) => value * scale)));
      // The light goes round faster than the rings, and against the ring next to it as well.
      gl.uniform2fv(dial.at('turns[0]'), Array.from({ length: DIAL_RINGS }, (_, index) => [index < rings.length - 1 ? turn : 0, LIGHT_TURN].map((each) => (((clock * each) / 60) * (-0.78) ** index) % 1)).flat());
      set(dial, { beam: [beam.east - east, beam.half, beam.foot - north, beam.top - north].map((value) => value * scale), surge: surging(layer.surge), runes: layer.runes ?? 0 });
      panel(dial, on([east, north]), across * scale, up * scale);
    }

    function drawStars(layer: Trail | Patch, amount: number) {
      const run = stars.get(layer);
      if (!run || !take(star, layer, amount)) return;
      const chase = 'chase' in layer ? layer.chase : undefined;
      set(star, { origin: on(run.origin), chase: chase ? [chase, run.count] : [0, 0] });
      gl.bindVertexArray(starArray);
      gl.drawArrays(gl.POINTS, run.first, run.count);
    }

    function drawTrail(layer: Trail, amount: number) {
      const line = ribbons.get(layer);
      if (!line) return;
      const { path, lights, speed, tail } = layer;
      const thick = Math.max(0.7 * ratio, layer.width * scale);
      const round = path.form === 'ellipse';
      // The lights of a ring come round again; along any other path new ones follow each other for a long time.
      const row = round ? Math.max(lights, 1) : 997;
      along(trail, line, layer, amount, { span: line.span, width: thick, reach: thick * 5 + 7 * ratio, line: layer.line, lights, row, tail, phase: ((clock * speed * lights) / line.span) % row, ends: round ? 0 : 0.08 });
      drawStars(layer, amount);
    }

    function drawVein(layer: Vein, amount: number) {
      const { gap, tail, speed, body = 0, loose = false } = layer;
      const thick = Math.max(1.2 * ratio, (layer.width / 2) * scale);
      const [wide, bright] = layer.halo === undefined ? [thick / 1.48, 0.4] : [Math.max(layer.halo * scale, 3 * ratio), 0.75];
      // The row of lights repeats after so many of them, which keeps the number short.
      const lights = { width: thick, gap, tail, loose: Number(loose), speed, surges: [...surging(layer.surge), ...surging(layer.surge, 1)], phase: ((clock * speed) / gap) % 97 };
      along(air, airs.get(layer), layer, amount, { ...lights, reach: wide * 2, halo: [wide, bright] });
      along(vein, ribbons.get(layer), layer, amount, { ...lights, reach: thick * 1.7, body });
    }

    const drawFire = (layer: Fire, amount: number) => along(fire, ribbons.get(layer), layer, amount, { reach: (layer.height / 2) * scale });

    function drawStorm(storm: Storm, amount: number) {
      const { at, hue, source } = storm;
      if (source !== undefined && take(patches.cast, { hue, strength: 1 }, amount)) {
        // It holds its breath before it strikes, and is spent after.
        set(patches.cast, { speed: 1, level: 2.6 * chargeAt(storm, clock) ** 2 });
        panel(patches.cast, on(at), source * scale, source * scale);
      }
      for (const strike of strikesAt(clock)) if (strike.storm === storm) drawStrike(strike, amount);
    }

    function drawStrike(strike: Strike, amount: number) {
      const { storm: { at, hue, strength, wild = false } } = strike;
      const lit = { hue, strength: flare(strike) * strength, seed: strike.seed % 97 };
      const channels = boltOf(strike);
      const [{ points }] = channels;
      const joints = Array.from({ length: JOINTS }, (_, joint) => points[Math.round((joint / (JOINTS - 1)) * (points.length - 1))]);
      const [first, middle, last] = [joints[0], joints[(JOINTS - 1) / 2], joints[JOINTS - 1]];
      const reach = Math.hypot(last[0] - first[0], last[1] - first[1]) * scale;
      // A short arc is too small a lamp to light the air as far as a bolt does.
      if (take(glare, { ...lit, strength: lit.strength * Math.min(1, 0.3 + reach / (320 * ratio)) }, amount)) {
        set(glare, { cloudy: wild ? 0 : 1 });
        gl.uniform2fv(glare.at('joints[0]'), joints.flatMap(([x, y]) => [(x - middle[0]) * scale, (y - middle[1]) * scale]));
        panel(glare, on([at[0] + middle[0], at[1] + middle[1]]), reach * 0.8 + 60 * ratio, reach * 0.8 + 60 * ratio);
      }
      if (!take(bolt, lit, amount)) return;
      const data = forkedOf(channels);
      set(bolt, { origin: on(at), width: Math.min(3.4 * ratio, Math.max(1.1 * ratio, reach / 160)), struck: strike.age / 0.045 + 0.1 });
      gl.bindVertexArray(strokes.array);
      gl.bindBuffer(gl.ARRAY_BUFFER, strokes.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STREAM_DRAW);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, data.length / 7);
    }

    function drawPatch(layer: Patch, amount: number, index: number) {
      const { look, at, size: [across, up] } = layer;
      if (look === 'twinkle') {
        drawStars(layer, amount);
        if (!still && !layer.chase) drawMeteor(layer, amount, index);
        return;
      }
      const used = patches[look];
      if (!take(used, layer, amount)) return;
      const [since, power] = surging(layer.surge);
      set(used, { speed: layer.speed ?? 1, surge: [since, power], level: 1.7 * power * smooth(since / 0.15) * Math.exp(-Math.max(since, 0) / (layer.surge?.fade ?? 0.7)) });
      const foot: Point = [look === 'plume' ? (across / 2) * PLUME_FOOT : 0, lies(layer) ? 0 : up / 2];
      panel(used, on([at[0] + foot[0], at[1] + foot[1]]), (across / 2) * scale * (look === 'jet' ? JET_SPREAD : 1), (up / 2) * scale);
    }

    function drawProcession(layer: Procession, amount: number) {
      const used = layer.look === 'soul' ? soul : patches.flame;
      for (const { at, height, shown, seed } of processionAt(layer, clock)) {
        if (shown === 0) continue;
        // A flame lights what it passes.
        if (layer.look === 'flame' && take(patches.cast, { ...layer, seed }, amount * shown)) {
          set(patches.cast, { speed: 2, level: 0.5 });
          panel(patches.cast, on([at[0], at[1] - height * 0.4]), height * 1.4 * scale, height * 0.8 * scale);
        }
        if (!take(used, { ...layer, seed }, amount * shown)) continue;
        set(used, { speed: 1 });
        panel(used, on(at), height * 0.36 * scale, (height / 2) * scale);
      }
    }

    function drawFlight(layer: Flight, amount: number) {
      const used = { sword, furnace }[layer.look];
      for (const { turn, since } of turnsAt(layer, clock)) {
        for (const miles of flights.get(layer)?.[turn] ?? []) {
          const whole = miles[miles.length - 1].when;
          const when = since + whole / 2;
          // It comes out of the mist, or from behind a peak, and is gone in the same way.
          const shown = smooth(when / 0.3) * smooth((whole - when) / 0.3);
          if (shown === 0 || !take(used, layer, amount * shown)) continue;
          const flown = flownBy(miles, when, layer.length, STREAK);
          const [, tip, hilt] = flown;
          const data = ribbonOf(flown, [tip.x, tip.y]);
          const long = Math.hypot(tip.x - hilt.x, tip.y - hilt.y);
          set(used, { origin: on([tip.x, tip.y]), reach: long * 0.8 * scale, blade: long * scale, way: [(tip.x - hilt.x) / long, (tip.y - hilt.y) / long] });
          gl.bindVertexArray(streaks.array);
          gl.bindBuffer(gl.ARRAY_BUFFER, streaks.buffer);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STREAM_DRAW);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, data.length / 8);
        }
      }
    }

    /** Now and then a star falls from a field, each time from another spot. */
    function drawMeteor(layer: Patch, amount: number, index: number) {
      const { at, size: [across, up] } = layer;
      const beats = clock / METEOR_BEAT + chance(index, 1);
      const beat = Math.floor(beats);
      const age = (beats - beat - 0.8 * chance(index, beat, 2)) * METEOR_BEAT;
      if (age < 0 || age > METEOR_LIFE || !take(meteor, layer, amount * smooth(age / 0.12) * smooth((METEOR_LIFE - age) / 0.45))) return;
      const lean = -0.35 - 0.5 * chance(index, beat, 3) - (chance(index, beat, 4) < 0.5 ? Math.PI / 2 : 0);
      const fallen = across * (0.35 * age - 0.1);
      const spot = on([at[0] + across * (chance(index, beat, 5) - 0.5) * 0.6 + Math.cos(lean) * fallen, at[1] + up * 0.35 * chance(index, beat, 6) + Math.sin(lean) * fallen]);
      panel(meteor, spot, across * 0.09 * scale, 4 * ratio, lean);
    }

    /** Motes that fill the screen, or keep within `radius` pixels of a spot. */
    function drawMotes(motes: Motes, amount: number, [x, y]: Point = [0, 0], radius = 0, index = 0) {
      const { shape, hue, second, speed, size, sway = 0, spin = 0, solid = 0, soft = 0 } = motes;
      const [kind, number] = SHAPES[shape];
      const [used, mesh] = kind === 'sheet' ? [sheet, cloth] : [spark, spots];
      // Around a small place there are fewer of them, and smaller ones.
      const share = radius > 0 ? Math.min(1, radius / (200 * ratio)) : 1;
      // What passes close by may not fill a phone.
      const room = radius > 0 ? Math.min(1, Math.min(width, height) / (700 * ratio)) : 1;
      const count = Math.round(Math.min(motes.count, SEEDS) * share * share);
      if (count === 0 || !take(used, { hue, second }, amount)) return;
      // Each swarm lives at a time of its own, or two that stand side by side would fly in step.
      set(used, { time: clock + index * 37.3, around: [x, y, radius], pan: [pan[0] * ratio, -pan[1] * ratio], speed, size: size * room * Math.max(0.5, share), sway, spin, solid, soft, drawn: DRAWN[shape] ?? 0 });
      gl.uniform1i(used.at('shape'), number);
      gl.bindVertexArray(mesh.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, mesh.count, count);
    }

    function drawBirds({ at, radius, squash, count, hue, minutes, size }: Birds, amount: number) {
      if (!take(bird, { hue }, amount)) return;
      set(bird, { around: [...on(at), radius * scale], squash, turn: (clock / minutes / 60) % 1, way: minutes < 0 ? -1 : 1, size: Math.max(9 * ratio, size * scale) });
      gl.bindVertexArray(spots.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, spots.count, count);
    }

    const shown = reaches.flatMap(({ layer, gauge, at, radius }, index) => {
      if (still && (!STILL.has(layer.kind === 'patch' ? layer.look : layer.kind) || ('chase' in layer && layer.chase))) return [];
      const [[x, y], half] = [on(at), radius * scale];
      if (x < -half || y < -half || x > width + half || y > height + half) return [];
      const amount = presence(gauge * scale);
      return amount > 0.004 ? [{ layer, amount, at, half, index }] : [];
    });
    if (shown.length > MOST) shown.sort((a, b) => b.half * b.amount - a.half * a.amount).splice(MOST);
    shown.sort((a, b) => a.index - b.index);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, front);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, hangs);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, painting);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, grain);
    for (const { layer, amount, at, index } of shown) {
      if (!still) ride = carriedAt(at, clock).map((value) => value * scale) as [number, number];
      switch (layer.kind) {
        case 'halo': drawHalo(layer, amount); break;
        case 'dial': drawDial(layer, amount); break;
        case 'trail': drawTrail(layer, amount); break;
        case 'vein': drawVein(layer, amount); break;
        case 'fire': drawFire(layer, amount); break;
        case 'storm': drawStorm(layer, amount); break;
        case 'patch': drawPatch(layer, amount, index); break;
        case 'procession': drawProcession(layer, amount); break;
        case 'flight': drawFlight(layer, amount); break;
        case 'motes': drawMotes(layer, amount, on(layer.at, layer.depth), layer.radius * scale, index); break;
        case 'birds': drawBirds(layer, amount); break;
      }
    }
    above();
    if (still) return;
    gl.bindTexture(gl.TEXTURE_2D, grain);
    const thick = smooth((level - 2.2) / 1.8) * 0.85;
    for (const { motes, amount } of weatherAt(view.east, view.north)) if (thick * amount > 0.01) drawMotes(motes, thick * amount);
  }

  return { draw: paint };
}
