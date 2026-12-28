import type { Point } from '@daoyuan/world-map/atlas';
import { BOTTLE } from '../art/bottle';
import { overlap } from '../art/ground';
import { BOTTLE_PICTURES } from '../art/pictures';
import { bottleAt, craneAt, returning, type Crane } from '../life/bottle';
import { mix, smooth } from '../math';
import { createBrush, type Stroke } from './brush';
import { fitted } from './contents';
import type { Mesh } from './device';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { areaOf, latest, type Look } from './look';
import { QUAD } from './meshes';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';

const { shore, water, lamp, flowers, meantFrom, bounds } = BOTTLE;
const { glass, house, close, answer } = BOTTLE_PICTURES;
const CLOSE = { pictures: [glass, close, answer], waits: true } as const;

/** Folded paper seen a little from above. The breast, the beak and both pleats of each wing share their creases. */
function paper({ size, pitch, yaw, bank, open, beat, fold, sit }: Crane) {
  const sides: number[] = [];
  const face = (a: Point, b: Point, c: Point, ink: number, seal = false) => {
    sides.push(...a, ...b, ...c, (ink >> 16) / 255, ((ink >> 8) & 255) / 255, (ink & 255) / 255, Number(seal));
  };
  const [cos, sin] = [Math.cos(pitch), Math.sin(pitch)];
  const [level, dip] = [Math.cos(.43 + bank), Math.sin(.43 + bank)];
  const [forward, across] = [Math.cos(yaw), Math.sin(yaw)];
  function point(x: number, y: number, z = 0): Point {
    const right = x * forward + z * across;
    const up = y * level * (1 - .16 * sit) - (z * forward - x * across) * dip;
    return [size * (cos * right - sin * up), size * (sin * right + cos * up)];
  }
  const breast = point(-.28 - .38 * open, .41);
  const back = point(.28 + .35 * open, .42);
  const keel = point(0, 0);
  const peak = point(.04, .89);
  function wing(side: number) {
    const near = side > 0;
    const turn = beat + side * .083 * open;
    const angle = mix(turn, near ? 1.21 : 1.38, fold);
    const tip = point(.04 + open * (.46 + .16 * Math.cos(turn)) + .39 * fold,
      .37 + Math.sin(angle) * (2.19 - .68 * fold), side * (2.26 - .86 * fold) * Math.cos(angle));
    const ridge = point(.19, .47, .32 * side);
    face(breast, back, tip, near ? 0xf6edcf : 0xe1ceb1);
    face(ridge, back, tip, near ? 0x95a4b4 : 0xa98b76);
    face(breast, ridge, tip, near ? 0xfff3d6 : 0xfbf0db, near);
  }

  wing(-1);
  // The neck and tail are the two inside reverse folds. Only the tip of the bill is dipped in cinnabar.
  const tail = point(.13 + 1.67 * open, 1.7 - .66 * open + .13 * fold);
  const edge = point(.28, .22, .11);
  face(peak, back, tail, 0xfff5dc);
  face(edge, back, tail, 0xc49c77);
  face(keel, edge, tail, 0xf6ddaf);
  const neck = point(-.18 - 1.18 * open, 1.58 - .24 * open - .16 * fold);
  const chin = point(-.02 - 1.1 * open, 1.5 - .39 * open - .14 * fold);
  const bill = point(-.16 - 1.62 * open, 1.19 - .24 * open - .16 * fold);
  face(breast, neck, chin, 0xfff5d9);
  face(breast, chin, keel, 0xd3b99c);
  face(breast, neck, keel, 0xffe6bb);
  face(neck, chin, bill, 0xa63b25);
  face(neck, point(-.16 - 1.14 * open, 1.59 - .36 * open - .16 * fold), bill, 0xee8150);
  face(breast, peak, back, 0xfff8d7);
  face(breast, keel, back, 0xe4c08c);
  face(keel, peak, back, 0xb6b8bb);
  wing(1);
  return Float32Array.from(sides);
}

/** Petals loosened by the wing fall past the sill. The bird's shadow settles on the plank before its last fold. */
function atWindow(stroke: Stroke, age: number, shadow: number) {
  for (let i = 0; i < 3; i++) {
    const t = age - i * .137;
    if (t <= 0 || t > 2.08) continue;
    const turn = 6 * t + i * 2.3;
    const x = 1.57 + i * .43 + .62 * Math.sin(3 * t + i) - 1.65 * t;
    const y = -1.39 + .87 * i + 1.42 * t - t * t * 2.38;
    const alpha = smooth(t / .09) * smooth((2.08 - t) / .55);
    stroke([x, y], [x + .26 * Math.cos(turn), y + .24 * Math.sin(turn)], .037, .115, 0xfff3d4, alpha, -.03);
  }
  if (shadow) {
    stroke([-.59, -.028], [.84, .02], .117, .093, 0x271d22, .54 * shadow, 0, 1);
    stroke([-.21, -.024], [.34, -.003], .076, .064, 0x1b1821, .75 * shadow, 0, 1);
  }
}

export function createBottle({ mesh, quad, show, surroundings: { grainMap } }: Palette, still: boolean): Drawing {
  let folds: Mesh | undefined;
  let brush: ReturnType<typeof createBrush> | undefined;
  const attention = createEased();
  const seen = latest((look: Look) => {
    const near = look.view.scale * (bounds[2] - bounds[0]) / meantFrom;
    return {
      sea: overlap(look.ground, water) ? smooth((near - .45) / .55) : 0,
      shore: overlap(look.ground, shore) ? smooth((near - .19) / .33) : 0,
    };
  });
  return {
    draws: ['bottle', 'paperCrane', 'poses', 'strokes'],
    asleep(look) {
      const here = seen(look);
      return [...(here.shore ? [fitted(house, look.scale)] : []), ...(here.sea ? [fitted(glass, look.scale, 3)] : [])];
    },
    needs: ({ awake }, stays) => stays || awake.bottle !== undefined ? CLOSE : undefined,
    paint(draw, { look, now, clock, pointed, awake: { bottle: since = -1 } }) {
      const here = seen(look);
      if (!here.sea && !here.shore) return;
      const cottage = here.shore && ((since > 0 ? show(close, now) : undefined) ?? show(house, now));
      if (cottage) {
        const opacity = here.shore * (since > 0 ? 1 : paintOpacity(now - cottage.since));
        draw({ pipeline: 'inset', mesh: quad, textures: { picture: cottage.texture }, numbers: { area: areaOf(look, shore), opacity } });
      }
      const vial = here.sea && show(glass, now);
      if (!vial && since < 0) return;
      const again = returning(since);
      const bottle = bottleAt(still ? 0 : clock, again ? -1 : since);
      const crane = craneAt(since, bottle);
      const layers = since >= 0 && cottage && show(answer, now);
      function layer(pose: number, opacity: number) {
        if (!layers || !opacity) return;
        const area = areaOf(look, pose ? flowers.area : lamp.area);
        draw({ pipeline: 'poses', mesh: quad, textures: { picture: layers.texture }, numbers: { area, opacity, grid: [2, 1], pose } });
      }
      const flame = .951 + .034 * Math.sin(since * 6.3) + .015 * Math.sin(since * 17.4);
      layer(0, crane.lamp * flame);
      if (layers && crane.brush > 0 && again < 1) {
        brush ??= createBrush({ mesh }, 5);
        atWindow(brush.scaled(1, 1 - again), crane.brush, crane.shadow);
        draw({ pipeline: 'strokes', ...brush.take(), numbers: { origin: look.on(BOTTLE.sill) }, textures: { grainMap } });
      }
      const bird = (pose: Crane, opacity: number) => {
        if (!opacity) return;
        folds ??= mesh({ row: 'corner', data: QUAD }, { row: 'paper' });
        const numbers = { origin: look.on(pose.at), opacity, lamp: pose.lamp };
        draw({ pipeline: 'paperCrane', mesh: folds, stream: paper(pose), textures: { grainMap }, numbers });
      };
      const visible = vial ? here.sea * paintOpacity(now - vial.since) : 0;
      bird(crane, since <= 0 ? visible : 1 - again);
      if (again && visible) bird(craneAt(-1, bottle), again * visible);
      layer(1, 1 - again);
      if (!vial) return;
      const gaze = still ? 0 : attention(Number(pointed === 'bottle'), now, [320, EASE.soft]);
      const { x, y, tilt, cork } = bottle;
      const opacity = visible * (again || bottle.visible);
      if (opacity) draw({
        pipeline: 'bottle', mesh: quad, textures: { picture: vial.texture, grainMap },
        numbers: { area: areaOf(look, water), glass: [x, y, tilt], cork, gaze, opacity },
      });
    },
  };
}
