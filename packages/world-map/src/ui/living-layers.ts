import { weatherAt } from './atmosphere';
import type { View } from './camera';
import { program, type Program } from './graphics';
import { chance, DISC_SPREAD, lengthOf, presence, reachOf, samplesOf, smooth, type Birds, type Disc, type Hue, type Living, type Motes, type Patch, type Path, type Point, type Sample, type Trail } from './living';
import { BOLT, CORE, GLARE, GLYPH, HALO, JOINTS, METEOR, PANEL, PATCHES, PLUME_FOOT, RIBBON, RINGS, STAR, STARS, TRAIL } from './living-shaders';
import { BIRD, BIRDS, SHAPES, SHEET, SHEETS, SPARK, SPARKS } from './mote-shaders';
import { boltOf, flare, strikesAt, type Channel, type Strike } from './storm';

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

export type LivingLayers = Readonly<{ draw(shot: Shot): void }>;

/** Layers drawn at once. The largest go first, so no device pays for what is hardly there. */
const MOST = 36;
const SEEDS = 260;
/** Seconds of its way that a mote draws out behind it. */
const DRAWN: Readonly<Partial<Record<Motes['shape'], number>>> = { ember: 0.22, wisp: 1.1, sand: 0.05, snow: 0.015 };
/** Seconds between the moments at which a star field may drop a star, and how long one falls. */
const [METEOR_BEAT, METEOR_LIFE] = [9, 0.8];
const SHEET_CELLS = [4, 6] as const;

type Run = Readonly<{ first: number; count: number; origin: Point }>;

/** A band of triangles between the two sides of a line. It begins and ends with one that has no area, so that the next band can follow in the same strip. */
const stripOf = (sides: readonly ((side: number) => readonly number[])[]) => [...sides[0](-1), ...sides.flatMap((side) => [...side(-1), ...side(1)]), ...sides[sides.length - 1](1)];

/** The vertices of a ribbon: where it lies from its origin, which way it runs, its side, and what its shader reads along it. */
function ribbonOf(samples: readonly Sample[], [east, north]: Point): number[] {
  const last = samples.length - 1;
  const closed = Math.hypot(samples[0].x - samples[last].x, samples[0].y - samples[last].y) < 1e-6;
  return stripOf(samples.map(({ x, y, along, front }, index) => {
    const before = samples[index - 1] ?? samples[closed ? last - 1 : 0];
    const after = samples[index + 1] ?? samples[closed ? 1 : last];
    const [ax, ay, bx, by] = [x - before.x, y - before.y, after.x - x, after.y - y];
    const run = Math.hypot(after.x - before.x, after.y - before.y);
    // How it bends: the reciprocal of the radius of the turn, positive to the left.
    const bend = (2 * (ax * by - ay * bx)) / (Math.hypot(ax, ay) * Math.hypot(bx, by) * run || 1);
    return (side: number) => [x - east, y - north, (ax + bx) / run, (ay + by) / run, side, along, front, bend];
  }));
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

/** Where the stars of a path stand. */
const nodesOf = (path: Path): readonly Point[] => ('points' in path ? path.points : samplesOf(path).filter((_, index) => index % 16 === 8).map(({ x, y }) => [x, y]));

/** Draws every living layer over the finished scene, in the order they are listed, and the weather over them. */
export function createLivingLayers({ gl, grain, living }: Readonly<{
  gl: WebGL2RenderingContext;
  /** Four fields of soft noise that repeat, one per channel. */
  grain: WebGLTexture;
  living: readonly Living[];
}>): LivingLayers {
  const compiled = <Look extends string>(vertex: string, looks: Readonly<Record<Look, string>>) => (
    Object.fromEntries(Object.entries<string>(looks).map(([look, fragment]) => [look, program(gl, vertex, fragment)])) as Record<Look, Program>
  );
  const patches = compiled(PANEL, PATCHES);
  const { glyph, meteor, glare } = compiled(PANEL, { glyph: GLYPH, meteor: METEOR, glare: GLARE });
  const { trail, halo } = compiled(RIBBON, { trail: TRAIL, halo: HALO });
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
  const strokes = vertices([], [4, 3]);

  // Paths and star fields never change, so their vertices are laid down once: a star is its spot, its width and a number of its own.
  const [ribbons, stars] = [new Map<Living, Run & { span: number }>(), new Map<Living, Run>()];
  const [ribbonData, starData]: [number[], number[]] = [[], []];
  const lay = (layer: Living, path: Path) => {
    const samples = samplesOf(path);
    const origin: Point = [samples[0].x, samples[0].y];
    const data = ribbonOf(samples, origin);
    ribbons.set(layer, { first: ribbonData.length / 8, count: data.length / 8, origin, span: lengthOf(samples) });
    for (const value of data) ribbonData.push(value);
  };
  for (const [index, layer] of living.entries()) {
    if (layer.kind === 'disc' && layer.look === 'halo') lay(layer, { form: 'ellipse', at: layer.at, radius: layer.radius, squash: layer.squash });
    if (layer.kind === 'trail') {
      lay(layer, layer.path);
      const { stars: size, path } = layer;
      if (size === undefined) continue;
      const nodes = nodesOf(path);
      const [origin] = nodes;
      stars.set(layer, { first: starData.length / 4, count: nodes.length, origin });
      for (const [node, [x, y]] of nodes.entries()) starData.push(x - origin[0], y - origin[1], size * (0.7 + 0.6 * chance(index, node, 1)), chance(index, node, 2));
    }
    if (layer.kind === 'patch' && layer.look === 'twinkle') {
      const [across, up] = layer.size;
      const count = Math.round(Math.min(160, 40 + (across * up) / 160));
      stars.set(layer, { first: starData.length / 4, count, origin: layer.at });
      for (let each = 0; each < count; each += 1) {
        const [turn, out] = [chance(index, each, 1) * Math.PI * 2, Math.sqrt(chance(index, each, 2)) / 2];
        // Few are large.
        starData.push(Math.cos(turn) * out * across, Math.sin(turn) * out * up, 0.9 + 3.6 * chance(index, each, 3) ** 5, chance(index, each, 4));
      }
    }
  }
  const [ribbonArray, starArray] = [vertices(ribbonData, [4, 4]).array, vertices(starData, [4]).array];
  const reaches = living.map((layer) => ({ layer, ...reachOf(layer) }));

  function paint({ view, width, height, ratio, clock, still, pan }: Shot) {
    const scale = view.scale * ratio;
    const level = Math.log2(scale / 0.08);
    /** Where a spot is on the canvas, or something `depth` nearer than it. */
    const on = ([east, north]: Point, depth = 0): Point => [width / 2 + (east - view.east) * scale * (1 + depth), height / 2 + (north - view.north) * scale * (1 + depth)];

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
      return true;
    };
    const panel = (used: Program, [x, y]: Point, halfWidth: number, halfHeight: number, tilt = 0) => {
      set(used, { area: [x, y, halfWidth, halfHeight], lean: [Math.cos(tilt), Math.sin(tilt)] });
      gl.bindVertexArray(corners);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    function drawDisc(layer: Disc, amount: number) {
      const turns = (clock * layer.turn) / 60;
      if (layer.look === 'halo') {
        const line = ribbons.get(layer);
        if (!line || !take(halo, layer, amount)) return;
        const thick = Math.max(0.8 * ratio, layer.radius * 0.0045 * scale);
        set(halo, { origin: on(line.origin), width: thick, reach: thick * 9 + 5 * ratio, phase: turns });
        gl.bindVertexArray(ribbonArray);
        gl.drawArrays(gl.TRIANGLE_STRIP, line.first, line.count);
        return;
      }
      if (!take(glyph, layer, amount)) return;
      // Whole turns are dropped here, where a number is long enough to count them all.
      gl.uniform1fv(glyph.at('spins[0]'), Array.from({ length: RINGS }, (_, ring) => (turns * 1.32 ** ring) % 1));
      const half = layer.radius * DISC_SPREAD * scale;
      panel(glyph, on(layer.at), half, half * (layer.squash ?? 0.5));
    }

    function drawStars(layer: Trail | Patch, amount: number) {
      const run = stars.get(layer);
      if (!run || !take(star, layer, amount)) return;
      set(star, { origin: on(run.origin) });
      gl.bindVertexArray(starArray);
      gl.drawArrays(gl.POINTS, run.first, run.count);
    }

    function drawTrail(layer: Trail, amount: number) {
      const line = ribbons.get(layer);
      if (!line || !take(trail, layer, amount)) return;
      const { path, lights, speed, tail } = layer;
      const thick = Math.max(0.7 * ratio, layer.width * scale);
      set(trail, { origin: on(line.origin), span: line.span, width: thick, reach: thick * 5 + 7 * ratio, line: layer.line, lights, tail, phase: (((clock * speed) / line.span) % 1) * lights, ends: path.form === 'ellipse' ? 0 : 0.08 });
      gl.bindVertexArray(ribbonArray);
      gl.drawArrays(gl.TRIANGLE_STRIP, line.first, line.count);
      drawStars(layer, amount);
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
        if (!still) drawMeteor(layer, amount, index);
        return;
      }
      const used = patches[look];
      if (!take(used, layer, amount)) return;
      set(used, { speed: layer.speed ?? 1 });
      const foot: Point = [look === 'plume' ? (across / 2) * PLUME_FOOT : 0, look === 'ripples' ? 0 : up / 2];
      panel(used, on([at[0] + foot[0], at[1] + foot[1]]), (across / 2) * scale, (up / 2) * scale);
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
    function drawMotes(motes: Motes, amount: number, [x, y]: Point = [0, 0], radius = 0) {
      const { shape, hue, second, speed, size, sway = 0, spin = 0, solid = 0, soft = 0 } = motes;
      const [kind, number] = SHAPES[shape];
      const [used, mesh] = kind === 'sheet' ? [sheet, cloth] : [spark, spots];
      // Around a small place there are fewer of them, and smaller ones.
      const share = radius > 0 ? Math.min(1, radius / (200 * ratio)) : 1;
      // What passes close by may not fill a phone.
      const room = radius > 0 ? Math.min(1, Math.min(width, height) / (700 * ratio)) : 1;
      const count = Math.round(Math.min(motes.count, SEEDS) * share * share);
      if (count === 0 || !take(used, { hue, second }, amount)) return;
      set(used, { around: [x, y, radius], pan: [pan[0] * ratio, -pan[1] * ratio], speed, size: size * room * Math.max(0.5, share), sway, spin, solid, soft, drawn: DRAWN[shape] ?? 0 });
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

    const shown = reaches.flatMap(({ layer, at, radius }, index) => {
      if (still && (layer.kind === 'storm' || layer.kind === 'motes')) return [];
      const [[x, y], half] = [on(at), radius * scale];
      if (x < -half || y < -half || x > width + half || y > height + half) return [];
      // A swarm is mostly air: it reads once its place is four times as large as another layer would have to be.
      const amount = presence(half * (layer.kind === 'motes' ? 0.5 : 2));
      return amount > 0.004 ? [{ layer, amount, half, index }] : [];
    });
    if (shown.length > MOST) shown.sort((a, b) => b.half * b.amount - a.half * a.amount).splice(MOST);
    shown.sort((a, b) => a.index - b.index);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, grain);
    for (const { layer, amount, index } of shown) {
      switch (layer.kind) {
        case 'disc': drawDisc(layer, amount); break;
        case 'trail': drawTrail(layer, amount); break;
        case 'storm': for (const strike of strikesAt(layer, clock)) drawStrike(strike, amount); break;
        case 'patch': drawPatch(layer, amount, index); break;
        case 'motes': drawMotes(layer, amount, on(layer.at, layer.depth), layer.radius * scale); break;
        case 'birds': drawBirds(layer, amount); break;
      }
    }
    if (still) return;
    const thick = smooth((level - 2.2) / 1.8) * 0.85;
    for (const { motes, amount } of weatherAt(view.east, view.north)) if (thick * amount > 0.01) drawMotes(motes, thick * amount);
  }

  return { draw: paint };
}
