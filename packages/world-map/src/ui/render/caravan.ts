import type { Point } from '@daoyuan/world-map/atlas';
import { atPass, PASS, RIM, ROAD, SCALE } from '../art/caravan';
import { depthIn } from '../art/sites';
import { caravanAt, foot, type Exchange, type Walker } from '../life/caravan';
import { chance, clamp, mix, smooth, TURN } from '../math';
import { createBrush, type Stroke } from './brush';
import type { Drawing } from './encounter';
import type { Palette } from './painter';
import type { Draw } from './recorder';
import { watchPath, type WalkFrame } from './walkers';

type Crossing = ReturnType<typeof caravanAt>;
const origin = atPass(0, 0);
const [INK, SHADE, BAY, OCHRE, GOLD, SUN] = [0x302329, 0x593327, 0x975531, 0xc7894b, 0xedb75c, 0xffe8af];
const [WINE, RED, BLUE, JADE] = [0x682320, 0xb93a21, 0x243639, 0x31615e];

/** The near legs catch the light just above the knee. On the far side the whole leg is in shade. */
function leg(stroke: Stroke, { at, scale }: Walker, stride: number, sink: number, fore: boolean, near: boolean) {
  const hip = (fore ? 17 : -18) + (near ? 2 : -2);
  const { reach, high } = foot(stride + (near ? 0 : .5) + (fore ? .14 : 0), 43 / scale);
  const root = at(hip, 32 + sink);
  const knee = at(hip + .51 * reach + (fore ? 1 + 3 * high : -5 - 3 * high), 17 + 4 * high);
  const ankle = hip + reach + (fore ? 1 : -1);
  const sole = (near ? 1 : 3.1) + high * 7;
  const heel = at(ankle, sole + 2);
  stroke(root, knee, fore ? 4.7 : 6.4, 1.8, near ? SHADE : INK, 1, fore ? -.7 : -1.8);
  stroke(knee, heel, 1.77, 1.2, near ? SHADE : INK, 1, .92);
  stroke(heel, at(ankle + 3.2, sole), 2.05, 1.4, INK, 1, -.9);
  if (near) {
    stroke(at(hip - 2.1, 32 + sink), knee, 2.9, 1.06, BAY, 1, fore ? -.45 : -1.25);
    stroke(knee, heel, .87, .32, OCHRE, .85, -.12);
  }
}

/** A split pennant tied to a roll of red wool, a high-necked wine jar, then a sheaf of long bamboo. */
function load(stroke: Stroke, at: Walker['at'], who: number, time: number) {
  const cloth = [WINE, BLUE, SHADE][who];
  const fold = [RED, JADE, OCHRE][who];
  stroke(at(-15, 44), at(13, 43), 13, 12, cloth, 1, -2);
  stroke(at(-17, 45), at(12, 43), 9, 8, fold, 1, -1.8);
  stroke(at(-18, 33), at(15, 33), 1.9, 1.4, GOLD, 1, -1.8);
  for (const x of [-15, -6, 4, 13]) {
    stroke(at(x, 32), at(x - 1.4 + Math.sin(time * 6 + x), 27), 1.52, .72, fold);
  }
  if (who === 0) {
    const flap = Math.sin(time * 5);
    stroke(at(-7, 49), at(-13, 86), 1.7, 1.14, INK);
    stroke(at(-13, 86), at(-13, 89), 2.4, 1.1, GOLD);
    stroke(at(-13, 78), at(-29, 75 + flap * 3), 6.6, 5, WINE, 1, 1.7);
    stroke(at(-14, 80), at(-44, 82 + flap * 4), 4.7, .41, RED, 1, 3);
    stroke(at(-15, 77), at(-37, 67 + flap * 5), 4.2, .37, RED, 1, 2.5);
    stroke(at(-13, 84), at(-40, 83 + flap * 4), 1.04, .32, GOLD, 1, 2.1);
    stroke(at(-18, 75), at(-20, 81), 1.07, .54, GOLD);
    stroke(at(-17, 53), at(13, 54), 7.2, 6.8, SHADE);
    stroke(at(-16, 55), at(12, 56), 4.8, 4.4, RED);
    for (const x of [-14, 9]) stroke(at(x, 59), at(x + 1, 51), 1.28, 1, GOLD, 1, -1.2);
    stroke(at(-15, 59), at(10, 60), 1.59, .61, SUN);
  } else if (who === 1) {
    stroke(at(-4, 60), at(-5, 75), 5.5, 4.8, SHADE);
    stroke(at(-12, 75), at(2, 75), 2.8, 2.15, RED);
    stroke(at(-4, 61), at(-3, 47), 12.6, 8.4, SHADE);
    stroke(at(-6, 62), at(-4, 47), 9.8, 6.2, OCHRE);
    stroke(at(-10, 66), at(-14, 57), 2.6, .74, SUN, 1, -1.46);
    stroke(at(-15, 57), at(7, 58), 1.34, 1, WINE, 1, -2.4);
    stroke(at(-14, 61), at(6, 63), .94, .64, GOLD, 1, -2.4);
  } else {
    for (let i = 0; i < 4; i++) {
      const end = 61 + 6 * i;
      const tip = -46 + 6.5 * i;
      stroke(at(10, 44), at(tip, end), 3.7, 2.7, BLUE);
      stroke(at(10, 46), at(tip, end + 1), 2, 1.35, i % 2 ? OCHRE : JADE);
      stroke(at(tip, end - 1), at(tip + .5, end + 2), 1.4, 1.1, GOLD);
    }
    stroke(at(-11, 47), at(-20, 66), 2.7, 1.86, WINE);
    stroke(at(-9, 47), at(-18, 66), 1.28, .88, RED);
  }
  // Square panniers sit lower than the humps. The two ties run right round them.
  stroke(at(-12, 42), at(8, 42), 9, 8, INK);
  stroke(at(-12, 43), at(8, 43), 7, 6, who === 2 ? JADE : BAY);
  stroke(at(-15, 45), at(8, 43), 2.7, .7, who === 2 ? BLUE : SHADE, .69, -1);
  stroke(at(-16, 49), at(11, 48), 1.85, 1, GOLD);
  for (const x of [-11, 5]) stroke(at(x - 1, 50), at(x + 1, 35), 1.36, .84, SUN, .94, -.62);
}

/** The two humps, low belly and folded neck follow the pack camel in tooling/city/travellers.py. */
function camel(stroke: Stroke, walker: Walker, who: number, age: number, rein: Point): Point {
  const step = walker.walked / 43 + who * .34;
  const beat = step * TURN;
  const sink = 1.34 * Math.sin(beat * 2);
  const at = (x: number, up: number) => walker.at(x, up + sink);
  const coat = [BAY, 0xb5743e, 0x825139][who];
  for (const fore of [false, true]) leg(stroke, walker, step, sink, fore, false);
  const swish = Math.sin(age * 3 + who);
  const tail = at(-33 + swish * 3, 21);
  stroke(at(-22, 42), tail, 1.9, 1.03, SHADE, 1, -4);
  stroke(tail, at(-34 + swish * 4, 14), 2.3, .69, INK);
  stroke(at(-18, 36), at(18, 35), 11.6, 12.4, SHADE, 1, -.8);
  stroke(at(-19, 38), at(17, 37), 9.8, 10, coat);
  stroke(at(-26, 40), at(-18, 46), 2, 1.18, GOLD, 1, 2);
  for (const x of [-14, 11]) {
    stroke(at(x - 2, 43), at(x, 54), 9, 5.1, coat, 1, 1.5);
    stroke(at(x - 9, 46), at(x, 58), 2.1, .5, GOLD, 1, 2);
  }
  load(stroke, at, who, age);
  for (const fore of [false, true]) leg(stroke, walker, step, sink, fore, true);

  // The bridle rides the nod. Its loose end and the little brass bell swing a beat later.
  const nod = 2 * Math.sin(beat + .7) + 2.3 * Math.sin(age * 1.6 + who);
  const head = (dx: number, up: number) => at(38 + dx + nod * .27, 60 + up + nod);
  const jaw = head(7, -3);
  stroke(at(21, 37), at(35, 39), 8.3, 4.92, SHADE, 1, -6.6);
  stroke(at(21, 39), at(34, 40), 5.4, 4.7, coat, 1, -5.4);
  stroke(at(33, 36), head(-1, 0), 5.4, 3.84, SHADE, 1, -1.7);
  stroke(at(32, 38), head(-2, 0), 3.76, 2.95, coat, 1, -1.6);
  stroke(at(24, 43), at(32, 43), 1.65, .72, GOLD, 1, -3);
  stroke(at(32, 42), head(-4, .6), 1.36, .57, GOLD, 1, -.69);
  for (let i = 0; i < 4; i++) stroke(head(-3, -i * 3), head(-9 + i * .42, -i * 3 - 4), 2.2, .29, coat);
  stroke(head(-1, 1), head(-6, 8), 2.19, .66, SHADE);
  stroke(head(1, 2), head(1.6, 7), 1.99, .38, OCHRE);
  stroke(head(-1, 0), head(11, -2), 5.2, 3.12, SHADE, 1, -.8);
  stroke(head(-1, .6), head(11, -1.7), 4, 2.3, coat, 1, .98);
  stroke(head(-3, 4), head(10, .2), 1.44, .53, GOLD, 1, 1.22);
  stroke(head(3, 1), head(3.4, .6), 1.19, 1, INK);
  stroke(head(7, 1.5), jaw, 1.35, 1.04, RED);
  stroke(head(8.5, -4), head(7, -9), 1.69, .3, SHADE, .88, -.68);
  stroke(jaw, head(-3, -1.3), .98, .78, RED, 1, 1.6);
  stroke(jaw, rein, .84, .66, SHADE, .95, -8.4 + Math.sin(beat));
  const clapper = at(31 + 2 * Math.cos(beat), 24);
  stroke(at(29, 36), clapper, 1.37, .65, WINE);
  stroke(clapper, at(31 + 2 * Math.cos(beat), 21), 1.06, 2.36, GOLD);
  return at(-21, 39);
}

/** He raises the crooked staff high over the brim, then points along the pass. */
function guide(stroke: Stroke, { at, walked, scale }: Walker, { age, signal }: Crossing): Point {
  const stride = walked / 34;
  const phase = stride * TURN;
  const rise = 1.3 * Math.sin(phase) ** 2;
  const waist = at(0, 19 + rise);
  for (const side of [0, .5]) {
    const { reach, high } = foot(stride + side, 34 / scale);
    const knee = at(reach * .43 + high * 5, 10 + 3 * high);
    const shoe = at(reach, 1 + high * 5);
    stroke(waist, knee, 4.1, 2.5, BLUE);
    stroke(knee, shoe, 2.75, 1.57, INK);
    stroke(shoe, at(reach + 4, 1 + 4.5 * high), 1.86, 1.14, INK);
  }
  const coat = (dx: number, up: number) => at(dx, up + rise);
  const hand = coat(-10 + 2 * Math.sin(phase), 22);
  stroke(coat(1, 30), hand, 4.5, 2.84, SHADE, 1, -3.3);
  stroke(coat(1, 30), waist, 6.59, 5.88, WINE);
  stroke(waist, at(-3, 10), 6.83, 8.93, BLUE, 1, -1.9);
  stroke(coat(-4, 23), at(-16 - Math.cos(phase) * 3, 8), 4.6, 1.1, WINE, 1, 2.37);
  stroke(coat(-2, 25), at(-11, 9), 4.1, 2.58, RED, 1, 1.6);
  stroke(coat(-5, 22), coat(5, 21), 1.84, 1.62, INK);
  stroke(coat(-4, 22), coat(3, 21), .96, .45, GOLD);
  stroke(coat(2, 37), coat(3, 31), 4.47, 3.84, SHADE);
  stroke(coat(4, 37), coat(6, 33), 1.87, 1, OCHRE);
  // Two tails of vermilion silk, with the last fold following the first.
  const wind = Math.sin(4 * age);
  stroke(coat(4, 32), coat(-10, 32 + wind), 2.83, 2.04, RED, 1, -.4);
  stroke(coat(-10, 32 + wind), coat(-27, 29 + 3.2 * wind), 2.25, .44, RED, 1, 3.19);
  stroke(coat(-10, 32 + wind), coat(-23, 26 - wind), 1.37, .27, WINE, 1, -2);
  stroke(coat(-9, 35), coat(12, 37), 1.74, 1.21, INK, 1, 1.12);
  stroke(coat(-3, 38), coat(6, 39), 3.28, 2.21, OCHRE);
  stroke(coat(-7, 36), coat(2, 43), 1.68, .63, SUN);
  stroke(coat(2, 43), coat(11, 38), 1.22, .72, BAY);
  const swing = Math.sin(phase);
  const reach = 12 + 5 * signal + 2 * swing;
  const lift = 24 + 18 * signal + Math.cos(phase);
  const wrist = coat(reach, lift);
  const elbow = coat(6, 22 + 9 * signal);
  stroke(coat(0, 29), elbow, 4.36, 3.9, RED);
  stroke(elbow, wrist, 4.1, 1.75, WINE, 1, -.92);
  stroke(coat(-2, 31), elbow, 1.38, .74, GOLD, .95, 1);
  const angle = .18 + .23 * swing + signal * (.54 + .36 * Math.cos(age * 4));
  const pole = (length: number) => coat(reach + length * Math.sin(angle), lift + length * Math.cos(angle));
  stroke(pole(-23), pole(18), 1.17, 1.58, INK);
  stroke(pole(8), pole(18), .65, .84, GOLD);
  stroke(pole(18), pole(23), 1.64, .93, SHADE, 1, -2.12);
  stroke(pole(23), pole(22), 1.78, 1.29, SUN);
  const tie = (dx: number, up: number) => coat(reach + 17 * Math.sin(angle) + dx, lift + 17 * Math.cos(angle) + up);
  stroke(tie(0, 0), tie(-8 - 6 * signal, -6 + wind * 3), 1.83, .42, RED, 1, 2 + wind);
  stroke(tie(-.65, 0), tie(-6 - 3 * signal, -8 - wind), 1.03, .3, WINE, 1, -2);
  stroke(wrist, pole(2), 1.84, 1.28, OCHRE);
  return hand;
}

/** Only the living feet scuff up grit. */
function dust(stroke: Stroke, { at, x }: Walker, width: number) {
  stroke(at(-width, 0), at(width, .3), 4.1, 3.6, INK, .36, -.66, 1);
  for (let i = 0; i < 8; i++) {
    const t = (x / 29 + chance(i, 3)) % 1;
    const dx = (chance(i, 4) * 2 - 1) * width - 19 * t;
    const h = 6 * t;
    stroke(at(dx, h), at(dx - 16, h + 2), 4 + t, .62, SUN, .49 * Math.sin(t * TURN / 2), 1.6, 1);
  }
}

/** Two low gusts exchange the ochre and the soot while the figures vanish edge-on. */
function gust(stroke: Stroke, from: Point, to: Point, turn: number, dark: boolean) {
  const show = Math.sin(turn * Math.PI);
  const colour = dark ? 0x554954 : 0xd99545;
  const edge = dark ? 0x87756c : SUN;
  const arch = (dark ? 24 : -51) * show;
  const at = (t: number, dx: number, dy: number): Point => [
    mix(from[0], to[0], t) + dx,
    mix(from[1], to[1], t) + 4 * arch * t * (1 - t) + dy - 9,
  ];
  for (let i = 0; i < 6; i++) {
    const off = (i - 2.5) * 31;
    const lo = clamp(turn * 1.61 - .62 + i * .021);
    const hi = clamp(turn * 1.61 - i * .043);
    const a = at(lo, off, 6 * Math.sin(i));
    const b = at(hi, off * .72, 9 * Math.cos(i));
    const bend = (b[0] < a[0] ? 1 : -1) * arch * (hi - lo) ** 2;
    stroke(a, b, 1, 12, colour, .48 * show, bend, 1);
    stroke(a, b, .21, 1.38, edge, .72 * show, bend);
  }
  for (let i = 0; i < 63; i++) {
    const dx = 330 * (chance(i, 1) - .5);
    const dy = 39 * (chance(i, 2) - .5);
    const t = clamp(turn * 1.54 - chance(i, 3) * .54);
    stroke(at(t, dx, dy), at(t + .018, dx, dy - 1), .27, 1.68 * chance(i, 4), i % 2 ? edge : colour, show);
  }
}

type Mark = Readonly<{ a: Point; b: Point; root: number; tip: number; bow: number }>;

/** Draw in tracing pixels. Keep the projected strokes for the hand, before turning north up. */
function pen(ink: ReturnType<typeof createBrush>, width: number, curve = 1, targets?: Mark[]): Stroke {
  const mark = ink.scaled(width / SCALE);
  return (a, b, root, tip, colour, opacity = 1, bend = 0, wet) => {
    const bow = curve * bend;
    mark([a[0] / SCALE, -a[1] / SCALE], [b[0] / SCALE, -b[1] / SCALE], root, tip, colour, opacity, bow, wet);
    if (targets && opacity > .5) targets.push({ a, b, root: width * root, tip: width * tip, bow: width * bow });
  };
}

/** The same tapered, bowed strokes as the brush. Leave the holes between legs and under the reins open. */
function underHand(x: number, y: number, room: number, { a, b, root, tip, bow }: Mark) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = Math.hypot(dx, dy) || 1;
  const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (length * length));
  const bend = 4 * bow * t * (1 - t) / length;
  return Math.hypot(x - a[0] - dx * t - dy * bend, y - a[1] - dy * t + dx * bend) < room + mix(root, tip, t);
}

export function createCaravan({ device, surroundings: textures, discover }: Palette) {
  const watch = watchPath(PASS, ROAD, .32, () => device.ready('caravan'));
  let brush: ReturnType<typeof createBrush> | undefined;
  const shadows: Mark[] = [];
  const bodies: Mark[] = [];
  let seenAt: Exchange | undefined;
  let exchange: Exchange | undefined;
  return {
    under([east, north]: Point, room: number) {
      if (!seenAt) return undefined;
      const [x, y] = [(east - origin[0]) * SCALE, (origin[1] - north) * SCALE];
      if (depthIn(RIM, [x, y]) < 0 || bodies.some((mark) => underHand(x, y, 0, mark))) return undefined;
      return shadows.some((mark) => underHand(x, y, room * SCALE, mark)) ? { tap() { exchange = seenAt; } } : undefined;
    },
    paint(draw: Draw, frame: WalkFrame) {
      shadows.length = bodies.length = 0;
      seenAt = undefined;
      const seen = watch(frame);
      if (!seen) {
        exchange = undefined;
        return;
      }
      const scene = caravanAt(seen.time, frame.clock, exchange);
      if (exchange && !scene.changing) discover();
      const amount = seen.amount * smooth(seen.time / .48);
      if (amount > .42 && !scene.changing) seenAt = { at: frame.clock, travel: scene.travel };
      const ink = brush ??= createBrush(device, 320);
      const show = (shade: number) => draw({
        pipeline: 'caravan', ...ink.take(), textures, numbers: { origin: frame.look.on(origin), amount, shade },
      });
      const line = ({ leader, train, way, shade }: Crossing['body']) => {
        const targets = seenAt && (shade ? shadows : bodies);
        const width = 1 - .21 * shade - 1.05 * shade * (1 - shade);
        const stroke = ({ scale }: Walker) => pen(ink, scale * width, way * (1 - .36 * shade), targets);
        if (shade < .5) {
          for (const walker of [leader, ...train]) dust(pen(ink, walker.scale * width), walker, walker === leader ? 9 : 21);
        }
        let rein = guide(stroke(leader), leader, scene);
        train.forEach((walker, i) => { rein = camel(stroke(walker), walker, i, scene.age, rein); });
        show(shade);
      };
      // The solid figures always cover the shadow, even halfway through a second crossing.
      line(scene.turn > .5 ? scene.body : scene.shadow);
      line(scene.turn > .5 ? scene.shadow : scene.body);
      if (scene.turn > 0 && scene.turn < 1) {
        const wind = pen(ink, 1);
        gust(wind, scene.body.middle, scene.shadow.middle, scene.turn, false);
        gust(wind, scene.shadow.middle, scene.body.middle, scene.turn, true);
        show(0);
      }
    },
  } satisfies Drawing;
}
