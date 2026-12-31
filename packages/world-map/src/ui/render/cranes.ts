import type { Point } from '@daoyuan/world-map/atlas';
import { atSpan, INK_SCALE, OPEN_AIR, SPAN } from '../art/cranes';
import { depthIn } from '../art/sites';
import { cranesAt, type Crane } from '../life/cranes';
import { smooth, TURN } from '../math';
import { createBrush, type Stroke } from './brush';
import type { Drawing } from './encounter';
import type { Frame } from './look';
import type { Palette } from './painter';
import type { Draw } from './recorder';
import { inSight } from './walkers';

type Scene = ReturnType<typeof cranesAt>;
const [INK, SLATE, BLUE, GREY, IVORY, SUN, GOLD, CINNABAR] = [
  0x142232, 0x263847, 0x526e80, 0x9baeb2, 0xf5f3df, 0xfff1c2, 0xe7a354, 0xcd3623,
];
const origin = atSpan(0, 0);

/** The wrist folds on the way up. The long flight feathers lag behind it, opening like a fan at the end of the stroke. */
function wing({ on, beat, glide, recoil }: Crane, side: number) {
  const lift = .13 + .79 * Math.cos(beat) * (1 - glide) + .29 * recoil;
  const hand = .09 + 1.02 * Math.cos(beat - .62) * (1 - glide) + .24 * recoil;
  const fold = (1 - glide) * Math.max(0, -Math.sin(beat)) ** 2;
  const at = (length: number, forward: number, up = 0) => {
    const arm = Math.min(40, length);
    const outer = length - arm;
    const across = arm * Math.cos(lift) + outer * Math.cos(hand) * (1 - .24 * fold);
    const high = arm * Math.sin(lift) + outer * Math.sin(hand) + 3 * Math.sin(length * .044);
    return on(forward - outer * .45 * fold, side * across, up + high);
  };
  return { at, elbow: at(22, 0), wrist: at(43, 10), tip: at(89, -6) };
}
type Wing = ReturnType<typeof wing>;

/** The primaries grow from a rounded bow. Only the outer four have space between their ends. */
const PRIMARIES = [
  [84, 9], [90, 4], [92, -3], [89, -10], [85, -15], [81, -19],
  [75, -22], [70, -26], [64, -27], [59, -31], [53, -32], [48, -34],
] as const;

function feathers(stroke: Stroke, { at, elbow, wrist }: Wing, near: boolean) {
  const [white, grey, dark] = near ? [0xe9e9db, 0x93abb6, INK] : [0xc6d6d4, 0x718d9d, SLATE];
  // A dark train of secondaries, then the separated quills at the fingers.
  for (let i = 0; i < 9; i++) {
    const l = 6 + 4.5 * i;
    const end = at(l + 4, -30 - 5 * Math.sin(i * .47), -3);
    stroke(at(l, -2), end, 6.2, 2.2, dark, 1, 1.5);
    stroke(at(l + 1, -6), end, 2.7, .3, BLUE, .64, 1.9);
  }
  for (let i = PRIMARIES.length - 1; i >= 0; i--) {
    const [l, leading] = PRIMARIES[i];
    const end = at(l, leading, -4 + Math.sin(i * .64));
    const root = at(47 - i * .6, 8 - i * 1.52);
    stroke(root, end, 6.3, i < 4 ? .93 : 2.37, dark, 1, 1.7);
    stroke(root, end, 3.3, .3, BLUE, .69, .75);
    stroke(root, at(l - 4, leading + 1, -2), 1.73, .37, grey, .6, 1.7);
  }
  // The white mantle is in two ranks. Its leading edge is warm against the cold reflected sky.
  for (let i = 0; i < 11; i++) {
    const l = 3 + 4.3 * i;
    const forward = 10 - 7 * Math.sin(i * .32);
    stroke(at(l, forward), at(l + 6, -23 + 5 * Math.sin(i * .32), -2), 6.8, 2, grey);
    stroke(at(l, forward + 2), at(l + 6, -19 + 5 * Math.sin(i * .32)), 5.4, 1.7, white, 1, 1.4);
  }
  for (let i = 0; i < 8; i++) {
    const l = 73 - .44 * i * i;
    stroke(at(42, 9 - i), at(l, 7 - i * 4), 5.8, 1.96, grey);
    stroke(at(44, 9 - i), at(l - 1 - (i % 3), 8 - i * 3.9, 1), 4.62, 1.13, white, 1, -1);
  }
  stroke(at(2, 6), elbow, 10.4, 8.6, white);
  stroke(elbow, wrist, 9.4, 5.6, white, 1, -1.8);
  stroke(at(4, 12), at(24, 6), 1.98, .7, SUN, .84, -1.2);
  stroke(at(23, 6), at(45, 15), 1.19, 1.76, IVORY, .91, 1.4);
  stroke(at(42, 14), at(80, 10), 1.7, .31, SUN, .8, -2);
  stroke(at(14, 1), at(29, -8), 2.1, .67, grey, .64, 1.25);
  stroke(at(41, 1), at(62, -11), 2.7, .61, grey, .7, 1.92);
}

function crane(stroke: Stroke, pose: Crane, far: Wing, near: Wing) {
  const { on, reach, raise, head, bill, beat, recoil, gape } = pose;
  feathers(stroke, far, false);
  for (const side of [-1, 1]) {
    const heel = on(-37, side * 3, -3 - 10 * recoil);
    const droop = 6 + 23 * recoil - Math.sin(beat);
    const toe = on(-61 + side * 3, side * 4, -droop);
    stroke(on(-9, side * 3, -4), heel, 2.3, 1.3, SLATE);
    stroke(heel, toe, 1.42, 1.12, INK);
    stroke(heel, toe, .67, .34, 0xb39373);
    stroke(toe, on(-70 + side * 3, side * 5, -droop - 1), 1.26, .41, INK);
    stroke(toe, on(-67 + side * 3, side * 3, -droop - 3), .95, .32, SLATE, 1, .51);
  }
  stroke(on(-6), on(-40, 0, 1), 10, .85, INK, 1, -1.8);
  stroke(on(-6, 0, 3), on(-38, 0, 6), 8.2, .54, GREY, 1, -2.4);
  stroke(on(-5, 0, 5), on(-36, 0, 8), 5.9, .44, IVORY);
  stroke(on(6), on(-20), 11.2, 6.8, BLUE);
  stroke(on(7, 0, 1), on(-22, 0, 2), 10, 6, IVORY, 1, 1.2);
  stroke(on(4, 0, -5), on(-17, 0, -3), 4.2, 1.5, GREY);
  stroke(on(2, 0, 4), on(17, 0, 2), 8.9, 4.7, IVORY);
  feathers(stroke, near, true);

  // The nape stays white above the ink of the throat. The two halves of the bill spring apart separately.
  const throat = on(reach * .62, 0, raise * .38 - 3);
  stroke(on(11, 0, 1), throat, 6.7, 3.5, SLATE, 1, 1.8);
  stroke(throat, head, 3.8, 4.35, INK, 1, -1.8);
  stroke(on(10, 0, 4), on(reach * .62, 0, raise * .38), 5.3, 1.78, IVORY, 1, 1);
  stroke(on(reach * .62, 0, raise * .38), on(reach, 0, raise + 3.5), 1.96, 2.4, IVORY, 1, -1.9);
  stroke(on(reach - 3, 0, raise), on(reach + 3, 0, raise), 5.9, 4.7, INK);
  stroke(on(reach - 5, 0, raise + 1.7), on(reach + 4, 0, raise + 2.2), 3.2, 1.8, IVORY);
  stroke(on(reach - 3, 0, raise + 4.4), on(reach + 3, 0, raise + 4.6), 2.8, 2, CINNABAR);
  stroke(on(reach - 3, 0, raise + 6.4), on(reach + 1, 0, raise + 6.6), 1.1, .6, 0xff9453);
  const eye = on(reach + 1.9, 0, raise + .6);
  stroke(eye, eye, 1.44, 1.44, GOLD);
  stroke(eye, eye, .92, .92, INK);
  const top = on(reach + 20, 0, raise - 6 + 4 * gape);
  stroke(on(reach + 4, 0, raise - 1), gape ? on(reach + 20, 0, raise - 6 - 6 * gape) : bill, 2.6, .58, 0x9c642f);
  stroke(on(reach + 4, 0, raise), top, 2.1, .52, GOLD);
  stroke(on(reach + 5, 0, raise + 1), top, 1.06, .24, SUN);
}

/** A scarlet fruit with two smaller berries, a bent stem and a little dust that catches the light. */
function medicine(stroke: Stroke, { angle, landed, size, at: [x, y] }: Scene['herb'], t: number) {
  const [sin, cos] = [Math.sin(angle) * size, Math.cos(angle) * size];
  const at = (a: number, b: number): Point => [x + a * cos + b * sin, y - a * sin + b * cos];
  const ember = at(0, 0);
  const light = (1 - smooth(landed / 1.4)) * (.77 + .14 * Math.sin(t * 6));
  stroke(ember, ember, 32, 32, 0xff8022, light * .43, 0, 1);
  stroke(ember, ember, 17, 17, 0xffbe35, light * .94, 0, 1);
  stroke(at(0, -14), ember, 1.13, 1.66, SUN, 1, 2);
  for (const side of [-1, 1]) {
    const leaf = at(15 * side, -11 + 5 * side);
    stroke(at(1, -6), leaf, 4.8, .5, 0x184f46, 1, -side * 2.7);
    stroke(at(1, -7), leaf, 3.5, .3, 0x72c57a, 1, -side * 3.8);
    stroke(at(1, -7), leaf, 1.3, .3, 0xffed71, 1, -side * 3.7);
    stroke(at(side * 5, -1), at(side * 6, 2), 4.3, 3, CINNABAR);
    stroke(at(side * 5, -2), at(side * 7, -1), 2, 1, 0xffb72b);
  }
  stroke(ember, at(0, 5), 6.2, 5, 0xa92617);
  stroke(at(0, -1), at(0, 4), 5.5, 4, 0xff4617);
  stroke(at(-1, -1), at(-2, 2), 3.7, 2, 0xffb629);
  stroke(at(-2, -2), at(-3, 0), 2.12, 1, 0xfffee1);
  if (!light) return;
  for (let i = 0; i < 7; i++) {
    const phase = (t * 1.64 + i / 7) % 1;
    const fleck: Point = [x + size * (8 + 20 * phase) * Math.cos(i * 4.5), y - size * (6 + phase * 29) * Math.sin(1.1 + .3 * i)];
    stroke(fleck, [fleck[0] - 1, fleck[1] - 2], 1.66, .36, 0xffdc6e, light * Math.sin(phase * Math.PI));
  }
}

function traveller(stroke: Stroke, { x, y, lift, step, slope, rim }: Scene['walker']) {
  const at = (dx: number, dy: number): Point => [x + dx, y + dy - lift];
  const sash = at(0, -28);
  const swing = Math.cos(step);
  stroke([x - 12, y - 12 * slope], [x + 13, y + 13 * slope], 6, 4, INK, .69, 0, 1);
  for (const side of [-1, 1]) {
    const phase = (step / TURN + (side < 0 ? .5 : 0)) % 1;
    const reach = (phase < .5 ? 1 - 4 * phase : -Math.cos(phase * TURN)) * 11.5;
    const high = Math.max(0, -Math.sin(phase * TURN)) * 6;
    const knee = at(.54 * reach + high + 2, -13 + reach * slope / 2 - high * .25);
    const foot: Point = [x + reach, y - high + slope * reach + side * 2 - 1.5];
    stroke(sash, knee, 5, 3.6, INK);
    stroke(knee, foot, 3.54, 2.1, SLATE);
    stroke([knee[0] - 1, knee[1]], [foot[0] - 1, foot[1] - 3], 1.53, .82, GREY);
    stroke(foot, [foot[0] + 5, foot[1]], 2.4, 1.7, INK);
  }

  // A short indigo robe, the trailing ends of the tie, and a hand steadying the load by its strap.
  const neck = at(5, -43);
  const hem = at(-11 - 3 * swing, -12 + 2 * swing);
  stroke(sash, hem, 8.4, 3.9, SLATE, 1, -3);
  stroke(sash, at(8 + 2 * swing, -14), 7.8, 4, 0x355361);
  stroke(sash, at(-2, -13), 8.4, 3.7, 0x386c7a);
  stroke(sash, hem, 5.7, 1.8, 0x6b9796, 1, -2);
  stroke(at(4, -24), at(8 + 2 * swing, -13), 2.2, .91, GREY);
  stroke(neck, sash, 9.5, 7.7, SLATE);
  stroke(at(3, -42), sash, 7.8, 5.3, 0x3e7982);
  stroke(at(3, -46), at(10, -37), 2.4, 1, IVORY);
  stroke(at(-7, -27), at(7, -29), 2.1, 1.66, 0x763522);
  stroke(at(-7, -28), at(5, -29), .93, .59, GOLD);
  stroke(at(-7, -27), at(-22, -17 + swing * 3), 2.4, .35, 0xaa4932, 1, -2.4);
  stroke([rim[0] + 6, rim[1] - 1], at(7, -44), 2.4, 1.8, 0x75452d, 1, -3);
  stroke(at(-6, -43), at(9, -36), 1.7, 1.2, 0xd8b272, 1, -4);
  const elbow = at(5 - 2 * swing, -28);
  stroke(at(2, -40), elbow, 6, 4.4, 0x274c5b);
  stroke(at(1, -42), elbow, 3.5, 1, GREY, 1, 1.7);
  stroke(elbow, at(10, -35), 5.3, 3, 0x366678);
  stroke(at(8, -32), at(11, -35), 2.9, 1.8, 0xd6d3bb);
  stroke(at(11, -35), at(10, -39), 2.3, 2, 0xdc9863);

  // The chin points down at the next board throughout.
  stroke(at(6, -46), at(7, -53), 4.3, 6, INK);
  stroke(at(9, -52), at(10, -46), 4, 2.9, 0xba784a);
  stroke(at(12, -51), at(14, -48), 1.9, .94, 0xffc276);
  stroke(at(0, -51), at(-4, -42), 2.87, .9, INK, 1, 1.32);
  stroke(at(-7, -55), at(23, -51), 2.4, 1.6, INK, 1, 1.5);
  stroke(at(6, -60), at(-7, -56), 5.04, 1.2, 0xd8a253);
  stroke(at(6, -60), at(23, -52), 5.1, .95, 0x85502c);
  stroke(at(6, -60), at(8, -56), 5.9, 6.1, 0xb57a35);
  for (let i = 0; i < 7; i++) stroke(at(5, -64), at(-6 + i * 4, -55 + i * .6), 1.3, .62, i < 4 ? SUN : GOLD, .64);
  stroke(at(-8, -56), at(23, -52), 1.31, .63, GOLD, 1, 1.7);
  stroke(at(-7, -56), at(4, -54), .93, .47, SUN);
  stroke([rim[0] - 10, rim[1]], [rim[0] + 10, rim[1]], 4, 4, 0x35281e, 1, -1.7);
}

/** The front plait lies over the fruit, so the last part of its fall is into the basket. */
function wicker(stroke: Stroke, [x, y]: Point, landed: number) {
  const at = (a: number, b: number): Point => [x + a, y + b];
  const face = at(2.4, 18);
  stroke(at(0, 9), face, 12, 8.4, 0x462c1d);
  stroke(at(-1, 8), face, 10.8, 7.3, 0x946337);
  for (let i = 0; i < 5; i++) {
    const r = 10.7 - .72 * i;
    const h = 4 + 4.3 * i;
    stroke(at(-r + i * .55, h), at(r + i * .55, h - 1), 1.77, 1.5, 0x613b24, 1, 2);
    stroke(at(-r + i * .55, h - 1), at(r + i * .55, h - 2), 1.3, .86, GOLD, 1, 1.82);
  }
  for (const a of [-8, -3, 3, 9]) stroke(at(a, 4), at(2.4 + .67 * a, 23), 1, .63, 0xebb25b, .85);
  stroke(at(-12, 0), at(12, 0), 2.5, 2.4, 0x54311c, 1, 3.9);
  stroke(at(-12, -1), at(12, -1), 1.35, 1, 0xffce73, 1, 3.3);
  for (const a of [-11, -7, 9]) {
    stroke(at(a * .72, 2), at(a * 1.52, -10 + a * .32), 3.8, .31, 0x325a42, 1, -1);
    stroke(at(a * .72, 2), at(a * 1.52, -10 + a * .32), 1.4, .3, 0xb1bb57, 1, -2);
  }
  if (landed > 0 && landed < 1.3) {
    const glow = smooth(landed / .09) * (1 - smooth(landed / 1.3));
    stroke(at(-8, -2), at(8, -2), 15, 12, 0xffad39, glow * .6, 2, 1);
    stroke(at(-10, -1), at(6, 0), 1.83, .95, SUN, glow, 1.7);
  }
}

/** Convert the tracing to the map's north-up coordinates, including the bend across a stroke. */
function pen(brush: ReturnType<typeof createBrush>, size: number, opacity: number): Stroke {
  const mark = brush.scaled(size / INK_SCALE, opacity);
  return ([x, y], [u, v], root, tip, ink, alpha, bend = 0, wet) => {
    mark([x / INK_SCALE, -y / INK_SCALE], [u / INK_SCALE, -v / INK_SCALE], root, tip, ink, alpha, -bend, wet);
  };
}

/** Keep only the last visible silhouettes. The empty air between wings still belongs to the valley. */
export function createCranes({ device, surroundings: textures, discover }: Palette) {
  let begun: number | undefined;
  let brush: ReturnType<typeof createBrush> | undefined;
  let startled = -Infinity;
  const tap = (clock: number) => { startled = clock; };
  const targets: Point[][] = [];
  return {
    under([x, y]: Point, room: number) {
      if (!targets.length) return undefined;
      const p: Point = [(x - origin[0]) * INK_SCALE, (origin[1] - y) * INK_SCALE];
      return depthIn(OPEN_AIR, p) > 0 && targets.some((line) => depthIn(line, p) > -10 - room * INK_SCALE) ? { tap } : undefined;
    },
    paint(draw: Draw, frame: Frame) {
      const { clock, moving, look } = frame;
      targets.length = 0;
      const amount = inSight(frame, SPAN, 6.4);
      if (!amount) {
        begun = undefined;
        return;
      }
      if ((begun === undefined && moving) || !device.ready('cranes')) return;
      begun ??= clock;
      const ink = brush ??= createBrush(device, 288);
      const { lead, chase, walker, herb, since, t } = cranesAt(clock - begun, clock - startled);
      if (herb.loose && herb.landed > 1) discover();
      const show = (behind: number, mist: number, foot: readonly number[] = [0, 0, 0]) => {
        draw({ pipeline: 'cranes', ...ink.take(), textures, numbers: { origin: look.on(origin), amount, behind, mist, foot } });
      };
      const flying = (pose: Crane) => {
        if (!pose.shown) return;
        const side = pose.cy > 0 ? 1 : -1;
        const [far, near] = [wing(pose, -side), wing(pose, side)];
        if (since < 0 && pose.shown * amount > .35) {
          // The wings overlap on the upstroke. Test each fan separately so the body stays reachable.
          const breast = pose.on(12);
          targets.push([pose.on(-52), breast, pose.head, pose.bill]);
          for (const fan of [near, far]) targets.push([pose.on(-21), fan.at(48, -32), fan.tip, fan.wrist, breast]);
        }
        crane(pen(ink, pose.size, pose.shown), pose, far, near);
        if (pose === lead && !herb.loose) medicine(pen(ink, herb.size, herb.shown), herb, t);
        show(pose.behind, pose.far);
      };
      flying(chase);
      flying(lead);
      if (walker.shown) {
        const stroke = pen(ink, 1, walker.shown);
        traveller(stroke, walker);
        if (herb.loose) medicine(pen(ink, herb.size, herb.shown), herb, t);
        wicker(pen(ink, 1, walker.shown), walker.rim, herb.landed);
        show(0, 0, [walker.x, walker.y, walker.slope]);
      }
    },
  } satisfies Drawing;
}
