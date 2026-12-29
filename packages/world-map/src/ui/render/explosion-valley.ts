import type { Point } from '@daoyuan/world-map/atlas';
import { EXPLOSION } from '../art/explosion';
import { blastAt } from '../life/explosion';
import { crownAt, dustAt, fireAt, heartAt, lineFireAt, lineOf, SMOKES, spillAt, stonesAt } from '../life/explosion-fire';
import { auraAt, CUT, cutAt, mirrorAt, rayAt, ringsAt, shaftAt, surgeAt, threadAt, type Ring } from '../life/explosion-spell';
import { EXPLODES as T } from '../life/explosion';
import type { Texture } from './device';
import type { Look } from './look';
import { gridOf, QUAD, seedsOf } from './meshes';
import type { Palette } from './painter';
import type { Draw } from './recorder';

/** The tones of a fire, from crimson to white gold (`FLAT` in its shader). All that burns together is drawn in one of them before the next, so that it runs into one body, and only the edge between two tones is seen. */
const TONES = [2, 3, 4, 5, 6];
/** Spots along the thread, along the line across the foothills and along a flame. */
const [THREAD, LINE, FLAME] = [90, 140, 18];
const EMBERS = 190;

/** A line over the ground as one strip: at each of its spots where that is, how far out, as a share of all of it, and on which side of the line. */
const strip = (spots: readonly Readonly<{ x: number; y: number }>[]) => Float32Array.from(spots.flatMap(({ x, y }) => { const share = x / Math.abs(spots[x < 0 ? 0 : spots.length - 1].x); return [x, y, share, -1, x, y, share, 1]; }));
/** The line in which the shaft cuts the foothills, as smooth as the ground over which it runs. */
function cutLine() {
  const at = (index: number) => CUT[Math.max(0, Math.min(CUT.length - 1, index))];
  return Array.from({ length: LINE + 1 }, (_, step) => {
    const whole = step / LINE * (CUT.length - 1);
    const index = Math.min(Math.floor(whole), CUT.length - 2);
    const u = whole - index;
    const [a, b, c, d] = [index - 1, index, index + 1, index + 2].map(at);
    return { x: b[0] + (c[0] - b[0]) * u, y: .5 * (2 * b[1] + (c[1] - a[1]) * u + (2 * a[1] - 5 * b[1] + 4 * c[1] - d[1]) * u ** 2 + (3 * b[1] - a[1] - 3 * c[1] + d[1]) * u ** 3) };
  });
}

/** What happens over the far bank: the rings and the thread that leads to them, the shaft, the fire, its dust and smoke, the front of the wave, and what the river shows of all that. */
export function createValley({ mesh, quad, surroundings: { grainMap, motion, front } }: Palette) {
  const puffs = mesh({ row: 'corner', data: QUAD }, { row: 'puff' });
  const flames = mesh({ row: 'corner', data: gridOf(FLAME, 1) }, { row: 'tongue' });
  const stones = mesh({ row: 'corner', data: gridOf(FLAME, 1) }, { row: 'stone' });
  const string = mesh({ row: 'corner', data: gridOf(THREAD, 1) });
  const cut = mesh({ row: 'cut', data: strip(cutLine()) });
  const foot = mesh({ row: 'cut', data: strip(lineOf(LINE)) });
  const embers = mesh({ row: 'corner', data: QUAD }, seedsOf(EMBERS, 91));

  /** `tip` is where the point of her sword is on the canvas, from which the thread comes. */
  return (draw: Draw, look: Look, since: number, tip: Point, { hills, relief }: Readonly<{ hills: Texture; relief: Texture }>) => {
    const { scale, ratio } = look;
    const origin = look.on(EXPLOSION.impact);
    const t = since - T.bursts;
    const { around: [dusk], glare } = blastAt(since);
    const light = { night: 1 - .62 * Math.min(dusk, 1), glare };
    const textures = { hills, grainMap, relief, front };

    const rings = ringsAt(since);
    const river = mirrorAt(since);
    if (rings.length > 0 || river.fire > 0 || river.streak > 0) {
      const shown = [0, 1, 2].flatMap((index) => { const ring = rings[index]; return ring ? [ring.y, ring.wide, ring.shine * (.35 + .65 * ring.lit) * Math.max(0, 1 - ring.broken * 2), 0] : [0, 1, 0, 0]; });
      draw({ pipeline: 'mirror', mesh: quad, numbers: { origin, rings: shown, fire: [t > 0 ? river.fire : 0, ...crownAt(Math.max(t, 0))], ran: river.ran, streak: river.streak }, textures: { motion, grainMap } });
    }
    const aura = auraAt(since);
    if (aura > 0) draw({ pipeline: 'flare', mesh: quad, numbers: { origin, aura }, textures });

    // The far halves of the rings lie behind the shaft, and the near ones before it.
    const shaft = shaftAt(since);
    const seal = ({ y, wide, turned, runes, style, lit, shine, jerk, broken }: Ring, half_: number) => { draw({ pipeline: 'seal', mesh: quad, numbers: { origin, y, wide, turned, runes, style, lit, shine, jerk, broken, half_, tall: 5, ground_: 0 }, textures }); };
    const ray = rayAt(since);
    for (const ring of rings) seal(ring, shaft || ray ? 1 : 0);
    if (ray) {
      const [east, north] = EXPLOSION.impact;
      const { from, thick, ...looks } = ray;
      draw({ pipeline: 'thread', mesh: string, numbers: { from_: look.on([east, north + from + 6]), to: origin, thick: Math.max(.8 * ratio, .10 * scale) * thick, bow: 0, gold: 1, blaze: 0, ...looks }, textures: {} });
    }
    if (!shaft && ray) for (const ring of rings) seal(ring, -1);
    if (shaft) {
      const { from, wide, shine } = shaft;
      draw({ pipeline: 'shaft', mesh: quad, numbers: { origin, from_: from, wide, shine, top: Math.max(60, look.ground[3] - EXPLOSION.impact[1] + 20) }, textures });
      for (const ring of rings) seal(ring, -1);
    }
    // The far half of the wave runs behind the fire, and the near one is ahead of it.
    const surge = surgeAt(since);
    if (surge) draw({ pipeline: 'surge', mesh: quad, numbers: { origin, ...surge, ...light }, textures });
    const line = cutAt(since);
    if (line) draw({ pipeline: 'cut', mesh: cut, numbers: { origin, ...line }, textures: {} });

    if (t > 0 && t < SMOKES) {
      const { column, far, cup, near } = fireAt(t);
      const { heart, ball, flows, ...skin } = heartAt(t);
      const half = (part: typeof far) => { if (part.count > 0) draw({ pipeline: 'crown', mesh: quad, numbers: { origin, heart, ball, ...light, ...skin, ...part }, textures }); };
      const melted = ({ billows, tongues }: typeof cup) => {
        for (const tone of TONES) {
          draw({ pipeline: 'puff', mesh: puffs, stream: billows, numbers: { origin, heart, tone, flows, ball }, textures });
          draw({ pipeline: 'tongue', mesh: flames, stream: tongues, numbers: { origin, tone, lies_: 0 }, textures });
        }
      };
      const rolls = dustAt(t);
      const dust = (behind: 0 | 1) => { if (rolls) draw({ pipeline: 'dust', mesh: quad, numbers: { origin, ...rolls, ...light, behind }, textures }); };
      dust(1);
      const burns = lineFireAt(t);
      if (burns) {
        for (const tone of TONES) draw({ pipeline: 'tongue', mesh: flames, stream: burns, numbers: { origin, tone, lies_: 1 }, textures });
        draw({ pipeline: 'curtain', mesh: foot, numbers: { origin, age: t, ...light, lies_: 1 }, textures });
      }
      const thrown = stonesAt(t);
      if (thrown.length > 0) draw({ pipeline: 'stone', mesh: stones, stream: thrown, numbers: { origin, ...light }, textures });
      const spill = spillAt(t);
      if (spill) draw({ pipeline: 'spill', mesh: quad, numbers: { origin, ...spill }, textures });
      // Sparks are seen around the fire. Before it they would be dark.
      const [high, up] = crownAt(t);
      draw({ pipeline: 'ember', mesh: embers, textures: {}, numbers: { origin: [origin[0], origin[1] + .5 * high * scale], age: t - .4, until: 3.4, lives: 2.4, spread: [.7 * up, 17], lift: 46, falls: 3.4, wind: [7, 1], size: .42, cool: 0, amount: 1 } });
      melted(column);
      half(far);
      melted(cup);
      half(near);
      dust(0);
    }
    const thread = threadAt(since);
    if (thread) {
      const [ring] = rings;
      const [east, north] = EXPLOSION.impact;
      const rim: Point = ring ? [east - ring.wide * .97, north + ring.y - 2] : [east - 49, north];
      draw({ pipeline: 'thread', mesh: string, numbers: { from_: tip, to: look.on(rim), thick: Math.max(.9 * ratio, .017 * scale), bow: .012, gold: 0, ...thread }, textures: {} });
    }
  };
}
