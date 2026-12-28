import type { Point } from '@daoyuan/world-map/atlas';
import { overlap } from '../art/ground';
import { CARP_LENGTH, MOONS, REFLECTIONS } from '../art/moons';
import { CARP } from '../art/pictures';
import { CARP_JOINTS, carpAt, drawnIn, type createLake, LANDING, MOON_TIME, moonrise, ninth, shedding, TAKEOFF, WATERLINE } from '../life/moons';
import { smooth } from '../math';
import { fitted } from './contents';
import { CARP_PARTS } from './contract';
import type { Mesh } from './device';
import type { Drawing } from './encounter';
import { latest, rectangleOf, touches, type Look } from './look';
import { gridOf, QUAD, seedsOf } from './meshes';
import type { Palette } from './painter';
import { lengthOf } from './pipelines';

const PARTS = Float32Array.from(Object.values(CARP_PARTS));
const STRIDE = lengthOf('moon');
const REFLECTED = ['moon', 'eddy'] as const;
const FISH = ['carp', 'splash', 'moonTrail', 'beads'] as const;
const LEAP = [...REFLECTED, ...FISH] as const;
/** WebKit can stop presenting frames while it compiles a batch. Prepare the ripple when the camera rests here,
 * then one part of the leap at each of the last four calms. */
const PREPARE = [
  { count: 1, pipeline: 'eddy' },
  ...FISH.map((pipeline, index) => ({ count: REFLECTIONS.length - FISH.length + index, pipeline })),
] as const;
const SUBMERGED = MOON_TIME.dive + .8;
const STILL = [0, 0, 0, 0] as const;

/** The nine moons of 青音湖. All the reflections share one draw, each on its own little patch of water. */
export function createMoons({ mesh, quad, surroundings, show }: Palette, { brush, reflections }: ReturnType<typeof createLake>): Drawing {
  let moons: Mesh | undefined;
  const rows = new Float32Array(REFLECTIONS.length * STRIDE);
  const spine = new Float32Array(CARP_JOINTS * 4);
  const nearIn = latest((look: Look) => overlap(look.ground, MOONS.body) ? smooth((look.view.scale - .65) / .44) : 0);
  const sheetIn = latest((look: Look) => fitted(CARP, look.scale, 2));
  let prepared = 0;
  let fish: Mesh | undefined;
  let spray: Mesh | undefined;
  let silk: Mesh | undefined;
  let beads: Mesh | undefined;
  function* prepareLeap() {
    fish = mesh({ row: 'corner', data: gridOf(40, 16) }, { row: 'fin', data: PARTS });
    yield;
    spray = mesh({ row: 'corner', data: gridOf(9, 1) }, seedsOf(216, 151));
    silk = mesh({ row: 'corner', data: gridOf(22, 1) }, { row: 'moon' });
    yield;
    beads = mesh({ row: 'corner', data: QUAD }, { row: 'bead', data: shedding() });
  }
  const preparing = prepareLeap();
  return {
    brush,
    get draws() { return fish ? LEAP : REFLECTED; },
    needs({ look, moving, awake: { moons: since } }) {
      const lake = reflections();
      if (since === undefined) {
        const next = PREPARE[prepared];
        if (!next || lake.count < next.count || moving || !nearIn(look)) return undefined;
        prepared++;
        return { pictures: [], prepare: next.pipeline };
      }
      if (!ninth(lake) || !nearIn(look) || since >= SUBMERGED) return undefined;
      if (!beads) preparing.next();
      return { pictures: [sheetIn(look)], waits: since >= MOON_TIME.calm };
    },
    paint(draw, { look, now, awake: { moons: since = -1 } }) {
      const lake = reflections();
      const near = nearIn(look);
      if (!near) return;
      const { count, struck } = lake;
      const { scale, on } = look;
      moons ??= mesh({ row: 'corner', data: QUAD }, { row: 'moon' });
      let wave: readonly number[] = STILL;
      const ripple = ([x, y]: Point, width: number, age: number, foam: number) => {
        if (age <= 0 || age >= 1) return;
        const area = rectangleOf(look, x - width / 2, y + width / 4, width, width / 2);
        wave = [area[0] + area[2] / 2, area[1] + area[3] / 2, area[2] / 2, age];
        draw({ pipeline: 'eddy', mesh: quad, textures: surroundings, numbers: { area, age, amount: near, foam } });
      };
      const age = since / MOON_TIME.calm;
      ripple(REFLECTIONS[struck].at, 81, age, 0);
      const leap = ninth(lake) && since > MOON_TIME.calm;
      const pose = leap && since > MOON_TIME.leap - .4 && since < SUBMERGED ? carpAt(since, spine) : undefined;
      const skin = pose ? show(CARP, now) : undefined;
      const carp = (mirror: number) => {
        if (!pose || !fish || !skin) return;
        const { at, u, feeding, gulp } = pose;
        draw({
          pipeline: 'carp', mesh: fish, textures: { picture: skin.texture, grainMap: surroundings.grainMap },
          numbers: { origin: on(at), span: CARP_LENGTH * scale, surface: (WATERLINE - at[1]) / CARP_LENGTH, flight: u, feeding, gulp, mirror, amount: near, spine },
        });
      };
      const out = since - MOON_TIME.leap + .17;
      const back = since - MOON_TIME.dive + .17;
      if (leap) {
        carp(1);
        ripple([TAKEOFF, WATERLINE], 76, out / 1.86, .53);
        ripple([LANDING, WATERLINE], 89, back / 2.34, .72);
      }
      const broken = smooth(age / .21) * smooth((.89 - age) / .53);
      const born = moonrise(since);
      const lip = pose ? [...on(pose.mouth), Math.cos(spine[2]), Math.sin(spine[2])] : STILL;
      let rising = false;
      let end = 0;
      for (let i = 0; i <= count; i++) {
        const { at, radius, bite, arc } = REFLECTIONS[i];
        const visible = i === count ? born : 1;
        if (!visible) continue;
        const lift = leap ? drawnIn(bite, since) : 0;
        if (lift >= 1) continue;
        const spot = on(at);
        const size = radius * scale;
        if (lift > 0) rising = true;
        else if (!touches(look, spot, size * 3)) continue;
        const scattered = i === struck ? broken : i === count ? 1 - born : 0;
        rows.set([spot[0], spot[1], size, near * visible, scattered, lift, bite, ...arc], end);
        end += STRIDE;
      }
      if (end) {
        const stream = rows.subarray(0, end);
        if (rising && silk) draw({ pipeline: 'moonTrail', mesh: silk, stream, textures: surroundings, numbers: { lip } });
        draw({ pipeline: 'moon', mesh: moons, stream, textures: surroundings, numbers: { lip, wave } });
      }
      if (leap) {
        if (beads && out > 0 && back < .58) draw({ pipeline: 'beads', mesh: beads, textures: surroundings, numbers: { age: since, amount: near } });
        carp(0);
        const dive = Number(back >= 0);
        const time = dive ? back : out;
        if (spray && time > 0 && time < 1.94) {
          draw({ pipeline: 'splash', mesh: spray, textures: surroundings, numbers: { origin: on([dive ? LANDING : TAKEOFF, WATERLINE]), age: time, amount: near, dive } });
        }
      }
    },
  };
}
