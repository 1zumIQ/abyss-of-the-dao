import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { FORD, STRIKE, WAIT, woodcutterAt } from '../life/woodcutter';
import { chance, mix, smooth } from '../math';
import { createBrush, type Stroke } from './brush';
import type { Device } from './device';
import type { Encounter } from './encounter';
import type { Draw, DrawCall } from './recorder';
import { watchPath, type WalkFrame } from './walkers';

type Walk = ReturnType<typeof woodcutterAt>;
type Brush = ReturnType<typeof createBrush>;
const [INK, SHADE, BLUE, FADED, LINEN, SUN] = [0x1c1d26, 0x243140, 0x475d6b, 0x93a7ab, 0xd5c298, 0xffefc8];
const [BARK, WOOD, HEMP, RUSSET, SKIN] = [0x302220, 0x794e37, 0xc18d55, 0x9c3623, 0xc78251];

function axes([x, y]: Point, size: number, tilt: number) {
  const [c, s] = [size * Math.cos(tilt), size * Math.sin(tilt)];
  return (right: number, up: number): Point => [x + c * right - s * up, y + s * right + c * up];
}

/** Split limbs bound in two places. The forked ends ride above the brim, the cut ends below the elbow. */
function bundle(stroke: Stroke, { body, size, lean, phase, weight, walk }: Walk) {
  const on = axes(body(.88, -.51 + weight), size, lean - .316 + .035 * walk * Math.sin(phase - .47));
  stroke(body(.1, .06), on(-.28, 2.39), .46, .39, INK);
  stroke(on(0, -.03), on(-.04, 2.86), .56, .67, BARK);
  stroke(on(-.2, 1.92), on(-.89, 3.83), .116, .035, WOOD, 1, .13);
  stroke(on(-.78, 3.36), on(-.5, 3.97), .058, .024, BARK, 1, -.073);
  stroke(on(.41, 2.26), on(1.12, 3.3), .133, .063, BARK, 1, -.068);
  stroke(on(.71, 2.64), on(1.09, 3.31), .074, .024, HEMP);
  stroke(on(.83, 2.77), on(1.38, 2.91), .074, .021, WOOD, 1, .049);
  stroke(on(.21, 3.23), on(.7, 4.13), .107, .044, BARK, 1, .04);
  stroke(on(.51, 3.88), on(.4, 4.38), .059, .017, HEMP, 1, -.061);
  stroke(on(.43, 3.62), on(.92, 3.85), .067, .024, WOOD, 1, .037);
  for (const [u, base, v, top, width] of [
    [-.47, .06, -.64, 3.19, .14], [.54, -.21, .61, 2.92, .15], [.22, .09, .48, 3.61, .138],
    [-.23, -.27, -.41, 4.12, .125], [0, -.15, .02, 3.23, .19], [.35, -.35, .29, 3.01, .109],
    [-.36, -.12, -.54, 2.83, .1], [.034, -.49, .19, 3.82, .086],
  ]) {
    stroke(on(u, base), on(v, top), width + .059, width + .04, BARK);
    stroke(on(u, base), on(v, top), width, width * .78, WOOD, 1, .069 * v);
    stroke(on(u - .055, base), on(v - .058, top), .04, .063, HEMP, .81, .16 * v);
    stroke(on(u, .72), on(v - .028, 1.19 + u), .079, .021, BARK);
    stroke(on(v - .091, top - .32), on(v - .086, top), .026, .044, LINEN);
    stroke(on(v - width * .74, top + .053), on(v + width * .73, top), .068, .064, SUN);
    stroke(on(u - .05, base), on(u + .06, base), .068, .054, HEMP);
  }
  for (const y of [.58, 2.4]) {
    stroke(on(-.64, y), on(.66, y + .08), .164, .151, BARK, 1, -.08);
    stroke(on(-.64, y + .03), on(.66, y + .12), .085, .067, LINEN, 1, -.08);
    stroke(on(-.61, y - .08), on(.6, y - .04), .048, .038, HEMP, 1, -.081);
    stroke(on(-.61, y + .06), on(-.19, y), .039, .023, SUN);
  }
  stroke(on(.61, .63), on(-.47, 2.4), .069, .046, LINEN, .93, -.13);
  stroke(on(.32, 2.36), on(.18, 2.49), .14, .06, BARK);
  stroke(on(.24, 2.43), on(.69, 1.98), .083, .03, LINEN, .84, .105);
  stroke(on(.47, 2.36), body(.13, 1.69), .117, .097, BARK, 1, -.07);
  stroke(on(.49, 2.4), body(.13, 1.74), .071, .059, LINEN, 1, -.07);
}

function strawHat(stroke: Stroke, { body, size, nod }: Walk) {
  const on = axes(body(-.09, 2.04), size, nod);
  stroke(on(.1, .04), on(.22, -.44), .36, .26, INK);
  stroke(on(-.13, .04), on(-.2, -.42), .302, .205, SKIN);
  stroke(on(-.35, -.08), on(-.46, -.25), .11, .056, SUN);
  stroke(on(-.38, -.115), on(-.22, -.14), .047, .032, INK);
  stroke(on(-.31, -.34), on(-.23, -.66), .119, .046, BARK, 1, -.046);
  stroke(on(-.08, -.2), on(.03, -.04), .094, .072, SKIN);
  stroke(on(.18, .01), on(-.03, -.59), .042, .024, HEMP, 1, .038);
  stroke(on(.32, -.16), on(.56, -.52), .117, .02, INK, 1, .09);
  // The sun reaches the left weave and stops at the dark underside.
  const [left, right, crown] = [on(-1.09, .03), on(1.02, .11), on(.07, .71)];
  stroke(left, right, .085, .106, BARK, 1, -.065);
  stroke(on(-.73, .18), on(.72, .23), .193, .172, WOOD);
  stroke(on(.04, .28), on(.07, .52), .465, .245, WOOD);
  stroke(crown, left, .177, .052, HEMP, 1, .042);
  stroke(crown, right, .177, .06, WOOD, 1, -.072);
  stroke(on(-.08, .61), on(-.48, .19), .14, .25, HEMP);
  stroke(on(-.16, .54), on(-.86, .12), .118, .057, LINEN);
  for (const i of [-3, -2, -1, 1, 2, 3]) stroke(on(.06 + .041 * i, .61), on(i * .25, .104), .022, .048, i > 0 ? HEMP : SUN, .72, .021);
  stroke(left, right, .073, .057, HEMP, 1, -.043);
  stroke(left, on(.11, .081), .06, .04, SUN, 1, -.031);
  stroke(on(-.06, .69), on(.18, .7), .091, .071, BARK);
  stroke(on(-.08, .758), on(.12, .772), .048, .03, SUN);
}

/** The loose sleeve hangs from the elbow. The hand goes all the way around the hilt. */
function arm(stroke: Stroke, pose: Walk, near: boolean) {
  const { body, size, hand, hitch, weight } = pose;
  const start = body(near ? -.02 : -.26, 1.34);
  const end = near ? hand : body(-.75 - .17 * hitch, 1.02 + .44 * weight);
  const dx = (end[0] - start[0]) / size;
  const dy = (end[1] - start[1]) / size;
  const span = Math.hypot(dx, dy);
  const fold = near ? Math.sqrt(Math.max(.065, 1.1 - span * span / 4)) / span : 0;
  const elbow = near
    ? [start[0] + (.49 * dx - dy * fold) * size, start[1] + (.49 * dy + dx * fold) * size] as const
    : body(-.58, .29);
  const forearm = (along: number, down = 0): Point => [mix(elbow[0], end[0], along), mix(elbow[1], end[1], along) - down * size];
  const cuff = forearm(.59);
  stroke(start, elbow, .391, .307, SHADE);
  stroke(elbow, cuff, .311, .267, SHADE);
  stroke(elbow, forearm(.46, .27), .29, .097, SHADE);
  stroke(start, elbow, .329, .23, near ? BLUE : SHADE, 1, -.064);
  stroke(start, elbow, .183, .051, FADED, .92, -.18);
  stroke(start, elbow, .053, .103, SHADE, .87, .09);
  stroke(start, forearm(.11), .061, .027, LINEN, .8, -.238);
  stroke(elbow, forearm(.37, .36), .23, .067, SHADE);
  stroke(elbow, forearm(.27, .24), .126, .031, BLUE);
  stroke(forearm(0, -.04), cuff, .255, .197, BLUE);
  stroke(forearm(0, -.11), forearm(.48, -.15), .09, .062, FADED, 1, -.055);
  stroke(forearm(.44), forearm(.62), .22, .18, LINEN);
  stroke(forearm(.62), forearm(.94), .144, .102, BARK);
  stroke(forearm(.62, -.06), forearm(.9, -.06), .074, .055, HEMP);
  stroke(forearm(.9), end, .137, .17, SKIN);
  stroke(forearm(.98, .092), forearm(1.072, .09), .076, .044, HEMP);
  stroke(forearm(.91, -.066), forearm(1.035, -.055), .085, .048, SUN);
}

function traveller(brush: Brush, pose: Walk) {
  const { feet, at, body, phase, walk, hip, size, shown, weight } = pose;
  if (!shown) return;
  const stroke = brush.scaled(size, shown);
  const waist = body(0, 0);
  stroke(at(-.89, -.05), at(2.37, -.41), .58, .64, INK, .44, .09, 1);
  arm(stroke, pose, false);
  for (const [i, foot] of feet.entries()) {
    const { lift } = foot;
    const sole = (right: number, up: number): Point => [foot.x + right * size, foot.y + (up + lift) * size];
    const ankle = sole(0, .24);
    const knee: Point = [mix(waist[0], foot.x, .57) - size * (.26 + .8 * lift), mix(waist[1], ankle[1], .52)];
    const contact = 1 - smooth(lift / .4);
    stroke(sole(-.38, -lift), sole(.81, -lift - .24), .15, .22, INK, .55 * contact, -.05, 1);
    stroke(sole(-.43, -lift), sole(.19, -lift - .04), .129, .091, BARK, .81 * contact, 0, 1);
    stroke(waist, knee, .36, .26, INK);
    stroke(waist, knee, .28, .214, i ? BLUE : SHADE, 1, -.07);
    stroke(waist, knee, .16, .08, i ? FADED : BLUE, .8, -.16);
    stroke(knee, ankle, .19, .134, BARK);
    stroke(knee, ankle, .142, .088, i ? LINEN : HEMP);
    for (const p of [.23, .55, .82]) {
      const a = mix(knee[0], ankle[0], p);
      const b = mix(knee[1], ankle[1], p);
      stroke([a - .13 * size, b], [a + .13 * size, b + .08 * size], .054, .04, SHADE);
    }
    const toe = sole(-.43, .134 - lift * .39);
    stroke(ankle, toe, .171, .114, INK, 1, .044);
    stroke(sole(-.29, .21 - lift * .23), sole(-.11, .09), .06, .037, LINEN);
    stroke(toe, sole(.13, .063), .064, .038, HEMP, 1, -.062);
    stroke(sole(-.47, .18 - lift * .39), toe, .047, .034, LINEN);
  }
  bundle(stroke, pose);

  const flap = .115 * walk * Math.cos(phase);
  const tail = at(.77 + flap, hip - .72 + flap);
  const front = at(-.54 + flap, hip - .74 - flap);
  stroke(waist, at(.11, hip - .73), .482, .575, SHADE);
  stroke(body(.29, .36), tail, .35, .089, BLUE, 1, .05);
  stroke(body(-.23, .07), front, .314, .17, BLUE, 1, -.086);
  stroke(body(-.11, .03), at(-.24 + flap, hip - .82), .25, .18, FADED);
  stroke(body(.063, .09), at(.22 + flap, hip - .84), .19, .135, BLUE);
  stroke(waist, body(0, 1.36), .432, .623, SHADE);
  stroke(waist, body(-.06, 1.45), .381, .502, BLUE);
  stroke(body(-.24, 1.69), body(-.37, .16), .205, .105, LINEN, 1, -.14);
  stroke(body(.19, 1.68), body(-.41, .51), .127, .095, FADED, 1, -.047);
  stroke(body(.32, 1.77), body(-.61, 1.12), .121, .086, BARK, 1, -.16);
  stroke(body(.27, 1.79), body(-.63, 1.17), .068, .047, LINEN, 1, -.157);
  stroke(body(-.61, 1.12), body(-.38, .14), .067, .054, HEMP, 1, -.052);
  stroke(body(-.41, .02), body(.43, .14), .141, .105, BARK);
  stroke(body(-.43, .07), body(.44, .19), .061, .036, HEMP);
  stroke(body(.38, .13), body(1.53, .18 + weight), .077, .041, HEMP);
  stroke(body(-.29, .12), body(-.42, -.18), .099, .037, LINEN, 1, -.05);
  stroke(body(-.23, .05), at(-.04 + flap, hip - .69), .074, .025, HEMP, 1, .08);
  stroke(body(-.23, 1.67), body(.32, 1.72), .131, .088, RUSSET);
  stroke(body(.15, 1.68), body(.84, 1.37 + flap), .089, .023, RUSSET, 1, -.06);
  strawHat(stroke, pose);
  arm(stroke, pose, true);
}

/** Bits of scale shaken out of the heap, then grit at the foot of the blade. */
function scatter(stroke: Stroke, [x, y]: Point, age: number, colour: number) {
  if (age < 0 || age > 1) return;
  for (let i = 0; i < 12; i++) {
    const t = age - .11 * chance(i, 1);
    if (t < 0) continue;
    const dx = (chance(i, 2) - .5) * 5.1;
    const u = x + dx * t;
    const v = y + t * (1.2 + 4.5 * chance(i, 3) - 7 * t);
    const show = smooth((.85 - t) / .46);
    stroke([u, v], [u + dx * .058, v + .12 - .35 * t], .089, .045, i % 3 ? colour : SUN, show);
    stroke([u, v - .1], [u + dx * .18, v - .16], .19 + t * .7, .14, colour, show * .37, -.12, 1);
  }
}

function blade(brush: Brush, { t, sword: { grip, tilt, length, light, size }, trail: [u, v] }: Walk) {
  const stroke = brush.scaled(size);
  const on = axes(grip, size, -tilt);
  const [guard, tip, pommel] = [on(0, -.52), on(0, -length), on(0, .56)];
  const [dx, dy] = [u - grip[0], v - grip[1]];
  const speed = smooth(Math.hypot(dx, dy) / 3.7);
  const ground = smooth((5.7 - tip[1]) / 5);
  if (ground) {
    const x = tip[0];
    stroke([x, -.36], [x + 1.25, -.56], .26, .095, INK, .37 * ground, -.043, 1);
    stroke([x, -.39], [x + .3, -.44], .23, .14, BARK, .52 * ground, 0, 1);
    stroke([x - .18, -.28], [x + .27, -.31], .52, .33, 0xffdd9a, .32 * light * ground, 0, 1);
  }
  if (speed) {
    stroke(grip, [u, v], .78, .12, 0xffdd9f, .51 * speed, -.13, 1);
    stroke(grip, [u, v], .092, .012, 0xffedbc, .6 * speed, -.13);
    stroke(guard, [u + .37, v], .062, .008, 0xe2f5ff, .49 * speed, -.19);
  }
  // A pitted spine, one surviving bevel, and a little sun running down it.
  stroke(guard, tip, 1.03, .59, 0xffcc83, .37 * light, 0, 1);
  stroke(guard, tip, .245, .059, INK);
  stroke(guard, tip, .194, .039, 0x94512d);
  stroke(on(.095, -.62), on(.03, -length + .27), .084, .027, 0x472f2c);
  stroke(on(-.1, -.61), tip, .101, .033, 0x8ea8b4);
  stroke(on(-.17, -.67), on(-.025, -length + .09), .05, .035, 0xe3e9dd);
  stroke(on(-.044, -.71), on(-.06, -.99), .092, .036, RUSSET);
  stroke(on(.043, -1.21), on(-.064, -1.55), .054, .066, HEMP);
  stroke(on(-.059, -1.81), on(.03, -2.3), .072, .026, WOOD);
  stroke(on(-.12, -.59), tip, .128, .063, 0xf9f5df, light, 0, .66);
  const down = -.6 - (length - .76) * smooth((t - 10.29) / .86);
  const glint = on(-.12, down);
  const beam = smooth(1 - Math.abs(t - 5.28) / .48) + smooth(1 - Math.abs(t - 10.57) / .34);
  stroke(glint, glint, .78 + beam, .61, 0xe5f5ff, light * .82, 0, 1);
  stroke(on(-1.06, down - .23), on(.82, down + .23), .043, .021, 0xfff5d5, beam);
  // Tarnished bronze quillons and a grip wound in dark red cord.
  stroke(guard, pommel, .123, .134, INK);
  stroke(on(-.038, -.43), on(-.036, .43), .082, .064, RUSSET);
  for (const h of [-.29, -.06, .17, .36]) stroke(on(-.1, h), on(.07, h + .062), .044, .024, HEMP);
  for (const side of [-1, 1]) {
    stroke(guard, on(side * .68, -.41), .171, .083, BARK, 1, -side * .11);
    stroke(on(0, -.46), on(side * .63, -.36), .093, .045, HEMP, 1, -side * .088);
    stroke(on(.24 * side, -.43), on(side * .6, -.34), .042, .033, SUN, 1, -side * .064);
  }
  stroke(on(0, -.44), on(0, -.71), .193, .078, HEMP);
  stroke(on(-.06, -.43), on(-.086, -.59), .079, .024, SUN);
  stroke(pommel, on(0, .71), .196, .124, BARK);
  stroke(on(-.07, .57), on(0, .71), .11, .08, HEMP);
  stroke(on(-.14, .66), on(.034, .73), .058, .023, SUN);
  // Two torn threads trail the pommel. They settle a beat later than the steel.
  const age = Math.max(0, t - STRIKE);
  const wave = .097 * Math.sin(t * 5) + .17 * Math.sin(t * 3.7) + .43 * Math.sin(14 * age) * smooth(1 - age);
  const loose = (share: number, sway: number): Point => [
    pommel[0] + share * (dx * .54 + (.52 + wave) * size) + sway,
    pommel[1] + share * (dy * .48 - 1.25 * size + speed * .37),
  ];
  const knot = loose(.43, .075);
  stroke(pommel, knot, .064, .104, RUSSET, 1, .085);
  stroke(knot, loose(1.14, -.06), .122, .021, RUSSET, 1, -.098);
  stroke(knot, loose(.94, .17), .063, .018, 0xe3753c, 1, -.065);
  scatter(stroke, [-26.91, 34.05], t - 5.43, 0xb98055);
  scatter(stroke, tip, t - STRIKE, LINEN);
  if (t > STRIKE) {
    const [x, y] = tip;
    const sunk = smooth(age * 9);
    stroke([x - .16, y], [x + .21, y + .02], .079, .115, 0x71604f, sunk);
    stroke([x - .24, y + .014], [x - .034, y + .074], .067, .029, LINEN, sunk);
  }
}

/** The sword stays beside the ford until the reader leaves. A passing view never starts the walk. */
export function createWoodcutter(device: Pick<Device, 'mesh' | 'ready'>, textures: DrawCall<'woodcutter'>['textures']) {
  const [east, north] = FORD;
  const slope: Extent = [east - 42, north - 2, east + 34, north + 43];
  const watch = watchPath(FORD, slope, WAIT, () => device.ready('woodcutter'));
  let brush: Brush | undefined;
  return {
    paint(draw: Draw, frame: WalkFrame) {
      const seen = watch(frame);
      if (!seen) return;
      const { time: t, amount } = seen;
      const { look } = frame;
      const pose = woodcutterAt(t);
      brush ??= createBrush(device, 288);
      // The hand closes over the grip. Later the traveller walks behind the planted sword.
      if (!pose.released) blade(brush, pose);
      traveller(brush, pose);
      if (pose.released) blade(brush, pose);
      draw({
        pipeline: 'woodcutter', ...brush.take(), textures,
        numbers: { origin: look.on(FORD), amount: amount * smooth(t / .45), behind: Number(pose.behindRidge) },
      });
    },
  } satisfies Encounter;
}
