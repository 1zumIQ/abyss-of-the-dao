import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { BANK, catches, fishingAt, FLOAT, type Haul, NEAR_FLOAT } from '../life/fishing';
import { chance, mix, smooth, TURN } from '../math';
import { createBrush, type Stroke } from './brush';
import type { Drawing } from './encounter';
import type { Frame } from './look';
import type { Palette } from './painter';
import type { Draw } from './recorder';
import { inSight } from './walkers';

type Fishing = ReturnType<typeof fishingAt>;
type Elder = Fishing['man'];
const [INK, JADE, LINEN, SUN, OCHRE, GOLD, RED, FOAM] = [0x142531, 0x287276, 0xd1e4d9, 0xffedbc, 0xb37339, 0xefbd63, 0xd44022, 0xbbe5e4];
const between = ([x, y]: Point, [u, v]: Point, t: number): Point => [mix(x, u, t), mix(y, v, t)];

/** A mossy shelf, with the lip of the stone in sun. */
function stone(mark: Stroke) {
  mark([-1.35, -.46], [1.77, -.27], .37, .16, INK, .88, -.11, 1);
  mark([-1.32, -.34], [.6, -.34], .26, .32, 0x233942);
  mark([.36, -.24], [1.36, -.22], .32, .17, 0x34474b);
  mark([-.99, -.08], [.78, -.02], .17, .24, 0x788071, 1, -.04);
  mark([.5, -.04], [1.44, -.12], .19, .04, 0xa6a38b);
  mark([.47, -.26], [1.24, -.16], .084, .02, 0x4f6665);
  mark([-.52, .04], [.98, .06], .07, .017, 0xd2d1ac);
  mark([-.91, -.49], [.33, -.66], .041, .026, FOAM, .55, -.08);
  mark([.41, -.64], [1.57, -.31], .045, .027, FOAM, .68, -.06);
  mark([-.79, .1], [.95, .05], .22, .12, INK, .87, -.03, .46);
}

/** The yellow face of a split cane, with dark bindings at the nodes. */
function bamboo(mark: Stroke, { rod, side }: Elder) {
  for (let i = -1; i < 9; i++) {
    const start = rod(i / 9);
    const end = rod((i + 1) / 9);
    const width = .094 - i * .0066;
    mark(start, end, width + .02, width + .017, INK, .93);
    mark(start, end, width, width - .009, i < 0 ? OCHRE : 0xd7a355);
    mark([start[0] - side * .02, start[1] + width * .55], end, width * .58, .014, SUN, .84);
    mark(start, rod((i + .075) / 9), width + .015, width, i % 3 ? INK : 0x9c3f23);
  }
}

/** Broad sleeves, one elbow hidden by the beard. The loose hem follows the wrists down. */
function robe(mark: Stroke, man: Elder, time: number) {
  const { at, side, lean, rod, legs, face, hat, peek } = man;
  const [cloth, dark, edge] = side > 0 ? [JADE, 0x183f4b, 0x82b6a7] : [0x9d4c28, 0x462933, 0xe09749];
  const shoulder = at(lean * .75 - .06, 1.81);
  const hip = at(-.13, .54);
  const sleeve = (front: boolean) => {
    const hand = front ? between(rod(.012), hat(1.09, .14), peek) : rod(.12);
    const elbow = between(shoulder, hand, .5);
    const wrist = between(shoulder, hand, .83);
    const low: Point = [elbow[0] - .12 * side, elbow[1] - .35];
    const corner: Point = [elbow[0] - side * .19, elbow[1] - .9 - .08 * Math.sin(time * 5.5)];
    mark(shoulder, low, .38, .34, INK);
    mark(low, corner, .36, .19, dark, 1, -.16 * side);
    mark(corner, wrist, .22, .32, dark);
    mark(shoulder, wrist, .33, .32, cloth, 1, -.28 * side);
    mark(shoulder, corner, .34, .05, cloth, 1, -.13 * side);
    mark(corner, wrist, .11, .27, cloth, 1, -.07 * side);
    mark(shoulder, wrist, .23, .105, edge, 1, -.18 * side);
    mark(shoulder, corner, .12, .026, LINEN, .77, -.16 * side);
    mark(corner, wrist, .042, .11, edge, 1, .1 * side);
    mark([wrist[0] - .14 * side, wrist[1] - .36], [wrist[0], wrist[1] + .16], .09, .13, LINEN);
    mark(wrist, hand, .125, .107, OCHRE);
    mark([hand[0] - .06 * side, hand[1] + .07], [hand[0] + .11 * side, hand[1] + .03], .076, .05, SUN);
  };
  sleeve(false);
  for (const far of [1, 0]) {
    const shin = .44 * far + .11 * Math.sin(time * 7 + far * 3) * legs;
    const knee = at(1.01 - .19 * far, .97 - .47 * legs - .47 * far);
    const ankle = at(1.56 - shin - .38 * legs, .12 - .79 * legs - .07 * far);
    mark(hip, knee, .43, .35, dark);
    mark(knee, ankle, .28, .16, dark, 1, -.11 * side);
    mark(knee, ankle, .19, .09, edge, 1, .04 * side);
    mark(ankle, at(1.92 - shin - .42 * legs, .14 - .87 * legs - .07 * far), .16, .12, INK, 1, -.075 * side);
    mark(hip, knee, .37, .21, cloth, 1, .08 * side);
    mark(at(.05, .72), knee, .12, .06, LINEN, .72, .09 * side);
  }
  // Folds of the long coat over the tucked foot, and a split straw cape.
  const tail = at(-1.18 - .25 * legs, .08 - .38 * legs + .11 * Math.sin(time * 3.1));
  mark(hip, shoulder, .54, .52, dark);
  mark(tail, hip, .21, .64, dark, 1, -.16 * side);
  mark(at(-.56, 1.49), at(-.76, .35 - .29 * legs), .36, .46, dark);
  mark(shoulder, tail, .55, .105, INK, 1, -.24 * side);
  mark(shoulder, tail, .5, .091, cloth, 1, -.21 * side);
  mark(hip, at(-.81, .39 - .33 * legs), .33, .29, cloth);
  mark(tail, at(.61, .16 - .28 * legs), .119, .26, dark, 1, -.15 * side);
  mark(at(-.28, 1.42), tail, .25, .041, edge, .73, -.06 * side);
  mark(at(-.24, .72), at(-.89, .04 - .42 * legs), .15, .026, dark, .86, .09 * side);
  mark(at(-.45, .62), tail, .084, .021, LINEN, .82, .055 * side);
  mark(hip, at(1.23, .67 - .36 * legs), .45, .12, cloth, 1, -.13 * side);
  mark(shoulder, at(.33, .9), .37, .29, cloth);
  mark(face(.06, -.39), at(.49, .97), .16, .071, LINEN);
  mark(hip, at(1.14, .61 - .45 * legs), .136, .04, edge, 1, -.18 * side);
  mark(at(-.36, .29), at(.87, .19 - .28 * legs), .08, .03, LINEN, .82, -.08 * side);
  mark(at(-.43, .89), at(.36, .86), .11, .088, INK, 1, -.08 * side);
  mark(at(-.46, .91), at(.28, .88), .055, .035, RED, 1, -.061 * side);
  for (let i = 0; i < 8; i++) {
    const end = at(-1.17 + .127 * i - .24 * legs, .5 + .06 * i + .11 * Math.sin(3.7 * i + time * 2));
    mark(at(lean * .78 - .44 + .083 * i, 1.94), end, .169, .045, [0x855330, 0xc18943, 0xd6ab65][i % 3], 1, -.19 * side);
  }
  bamboo(mark, man);
  sleeve(true);
}

/** Wind in the white whiskers, woven straw, and the red thread through the crown. */
function head(mark: Stroke, { side, face, hat, peek }: Elder, time: number) {
  const wave = .1 * Math.sin(time * 3.8 + side);
  mark(face(-.21, .17), face(-.56 + wave, -.94), .29, .031, 0x8baaaa, 1, -.12 * side);
  mark(face(-.29, .08), face(-.63, -.77), .14, .019, LINEN, 1, -.14 * side);
  mark(face(-.09, .18), face(.12, -.31), .46, .37, INK);
  mark(face(.11, .14), face(.23, -.33), .35, .286, 0xdb9252);
  mark(face(.38, -.12), face(.57, -.235), .13, .066, SUN);
  mark(face(.16, -.108), face(.413, -.116), .073, .052 + .044 * peek, INK);
  mark(face(.099, .002), face(.46, -.013), .076, .034, LINEN, 1, .042 * side);
  mark(face(-.05, -.08), face(.49 + wave, -1.19), .218, .054, 0x7e9e9e, 1, -.15 * side);
  mark(face(.21, -.32), face(.72 + wave, -1.35), .266, .024, LINEN, 1, -.15 * side);
  mark(face(.42, -.29), face(.74 - wave, -1.08), .109, .01, SUN, 1, -.11 * side);
  mark(face(-.13, -.09), face(.16 + wave, -.95), .12, .019, LINEN, 1, -.17 * side);
  mark(face(.31, -.29), face(.72, -.48 + wave), .082, .021, SUN, 1, .065 * side);
  // A shallow ellipse under a low cone. Only the near side catches the sun.
  mark(hat(-1.29, .13), hat(1.34, .16), .127, .106, INK, 1, .022 * side);
  mark(hat(-1.25, .18), hat(1.28, .19), .092, .074, 0x8b502b, 1, .225 * side);
  mark(hat(-.57, .51), hat(.5, .52), .31, .295, OCHRE);
  for (let i = -8; i <= 8; i++) {
    const u = i / 8;
    mark(hat(.088 * u, .96), hat(u * 1.31, .29 - .1 * u * u), .076, .118,
      u * side < -.15 ? (i % 3 ? GOLD : 0xf5d18a) : (i % 3 ? 0xce8f42 : 0xa96a32), 1, .053 * side * u);
  }
  mark(hat(-1.35, .15), hat(1.38, .17), .069, .049, SUN, .95, .134 * side);
  mark(hat(-.33, .85), hat(.36, .84), .066, .046, RED, 1, -.074 * side);
  mark(hat(-.09, .97), hat(.13, .98), .075, .039, SUN);
}

/** Turn a catch about the one point that the line holds. */
function swing(x: number, y: number, angle: number) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return (a: number, b: number): Point => [x + c * a - s * b, y + s * a + c * b];
}

function fish(mark: Stroke, x: number, y: number, t: number) {
  const flick = Math.sin(22 * t + 1.8 * Math.sin(8 * t));
  const at = swing(x, y, .34 * Math.sin(t * 6.5) + .28 * flick - .4 * smooth((t - 2.74) / .34));
  const tail = at(.52 * flick, -1.87 + .23 * flick * flick);
  const wave = .72 * Math.sin(22 * t - 1);
  for (const side of [-1, 1]) {
    const fin = at(wave + side * .51, -2.52 + .16 * wave * side);
    mark(tail, fin, .19, .05, 0xce5020, 1, side * .15);
    mark(tail, fin, .084, .02, 0xffb13f, 1, side * .19);
  }
  mark(at(-.21, -.53), at(-.71, -1.22), .16, .043, RED, .9, -.12);
  mark(at(0, -.34), tail, .44, .149, 0x964026, 1, -.27 * flick);
  mark(at(.03, -.15), tail, .31, .12, 0xff892a, 1, -.22 * flick);
  mark(at(.13, -.36), tail, .29, .046, SUN, 1, .18 - .23 * flick);
  mark(at(-.04, -.62), at(.52 * flick, -1.58), .25, .071, 0xffb529, 1, -.19 * flick);
  mark(at(.02, -.65), at(.72, -1.17 + .21 * wave), .16, .016, RED, .94, .11);
  mark(at(-.21, -.19), at(-.23, -.59), .18, .19, RED);
  mark(at(.06, -.29), at(.06, -.36), .106, .109, INK);
  mark(at(.09, -.28), at(.13, -.28), .043, .031, SUN);
  mark(at(-.1, -.072), at(.17, -.046), .057, .021, LINEN);
}

/** A cloth shoe with a hole in the toe. The wet sole hangs by a thread at the heel. */
function shoe(mark: Stroke, x: number, y: number, t: number) {
  const at = swing(x, y, -.37 + .47 * Math.sin(5.6 * t + .75) + 3 * Math.max(0, t - 2.8));
  const gape = .25 + .12 * Math.sin(t * 9);
  mark(at(-.11, -.04), at(.1, -.38), .091, .26, INK);
  mark(at(.13, -.49), at(1.71, -.49), .49, .42, INK, 1, -.19);
  mark(at(.18, -.44), at(1.8, -.52), .39, .32, 0x55443e, 1, -.21);
  mark(at(.13, -.18), at(1.32, -.33), .255, .11, 0xa8774c, 1, -.17);
  mark(at(.15, -.19), at(1.12, -.37), .174, .08, INK, 1, -.13);
  mark(at(1.21, -.53), at(1.88, -.34), .32, .25, 0x70422a, 1, .16);
  mark(at(1.55, -.28), at(1.91, -.29), .144, .157, INK, 1, .069);
  mark(at(1.66, -.13), at(1.94, -.26), .051, .016, GOLD);
  mark(at(-.28, -.68), at(2.07, -.59), .082, .04, 0xd6a057, 1, -.32);
  mark(at(-.29, -.82), at(2.17, -.69 - gape), .13, .072, INK, 1, -.41);
  mark(at(-.28, -.8), at(2.18, -.65 - gape), .084, .064, 0xffd78e, 1, -.4);
  mark(at(.85, -.94), at(.94, -1.31), .039, .021, SUN, 1, -.06);
  mark(at(1.12, -1.04), at(1.32, -1.36 - gape), .044, .017, GOLD, 1, .08);
  mark(at(.08, -.55), at(.32, -.62), .16, .149, 0x978365);
  for (const a of [.09, .26, .42]) mark(at(a, -.42), at(a - .09, -.76), .04, .021, SUN);
  // A strand of weed still clings to the toe.
  mark(at(1.83, -.74 - gape), at(1.6, -1.64), .088, .017, 0x759345, .94, .21);
  mark(at(1.83, -.74 - gape), at(2.24, -1.29), .07, .019, 0xa5b56b, .93, .08);
}

function sword(mark: Stroke, x: number, y: number, angle: number, [u, v]: Point, t: number) {
  const at = swing(x, y, angle + .085 * Math.sin(31 * t));
  const guard = at(0, 0);
  const tip = at(3.58, 0);
  const pommel = at(-1.19, 0);
  const speed = smooth(Math.hypot(x - u, y - v) / 2.6);
  const wake: Point = [u - (x - u) * .45, v - (y - v) * .45];
  mark(guard, wake, .55, .02, 0x81deff, speed * .67, .23, 1);
  mark(guard, wake, .062, .015, 0xc7f9ff, speed * .94, .29);
  mark(guard, tip, .95, .35, 0x71dfff, .7, 0, 1);
  mark(guard, tip, .244, .023, 0x195371);
  mark(at(.11, .06), tip, .162, .021, 0x71e5f8);
  mark(at(.22, .09), tip, .08, .032, 0xfaffff);
  const flash = at(.3 + 3 * (t * 1.6 % 1), .08);
  mark(flash, flash, .44, .44, 0xffffff, .86, 0, 1);
  mark(pommel, guard, .11, .134, INK);
  mark(at(-1.26, 0), at(-1.02, 0), .139, .088, GOLD);
  for (const side of [-1, 1]) {
    mark(at(-.24, .57 * side), guard, .089, .198, INK, 1, .1 * side);
    mark(at(-.18, .51 * side), at(.08, 0), .061, .136, GOLD, 1, .1 * side);
  }
  mark(guard, guard, .111, .111, RED);
  const tie = at(-1.74, .29 * Math.sin(t * 14));
  mark(pommel, tie, .046, .098, 0xfa492d, 1, .15);
  mark(tie, at(-2.39, .37 * Math.sin(t * 14 - 1)), .115, .009, RED, 1, -.1);
  mark(tie, at(-2.28, -.26), .073, .008, 0xff9e47, .87, .11);
}

function star(mark: Stroke, x: number, y: number, t: number) {
  const centre: Point = [x, y];
  const pulse = 1 + .17 * Math.sin(9 * t);
  const at = swing(x, y, .28 * Math.sin(4 * t));
  mark(centre, centre, 3.41 * pulse, 3.41 * pulse, 0xffbf49, .42, 0, 1);
  mark(centre, centre, 1.28, 1.28, 0xffc44a, .92, 0, 1);
  for (let i = 0; i < 8; i++) {
    const ray = i * TURN / 8;
    const size = (i % 2 ? .72 : i % 4 ? 1.74 : 1.36) * pulse;
    const point = at(size * Math.cos(ray), size * Math.sin(ray));
    mark(centre, point, i % 2 ? .096 : .29, .018, GOLD);
    mark(centre, point, .14, .008, 0xffffe8);
    const drift = (t * .85 + chance(i, 17)) % 1;
    const dust = at(Math.cos(ray) * (1.2 + drift * 1.6), 1.8 * Math.sin(ray) - drift * (1 + Math.max(0, t - 2.64) * 6));
    mark(dust, dust, .094, .094, SUN, Math.sin(Math.PI * drift));
  }
  mark(centre, centre, .43, .43, 0xffffff, 1, 0, 1);
}

/** The line catches the whisker. The wave of the spine reaches the tail just as the head turns down into the river. */
function wyrm(mark: Stroke, x: number, y: number, t: number) {
  const dive = smooth((t - 2.72) / .61);
  const at = swing(x, y, .14 * Math.sin(6 * t) + 2.64 * dive);
  const [deep, scale, crest] = [0x154552, 0x28a299, 0xffb440];
  const spine = Array.from({ length: 23 }, (_, i) => {
    const u = i / 22;
    const wave = 7.8 * u - 5.2 * t;
    const turn = 8.7 * u + .52 * Math.sin(wave);
    const dx = .57 + (.92 + .17 * u) * Math.sin(turn) + .49 * u * Math.sin(wave);
    return at(dx, -.29 - u * 3.33 + .16 * Math.sin(turn * 2) * u);
  });
  const tip = spine[22];
  const flap = Math.sin(7.3 * t);
  for (let j = -1; j <= 1; j++) {
    const fin = at(.46 + 1.24 * flap + j * .54, -4.55 + .28 * j * j);
    mark(tip, fin, .23, .029, j ? scale : crest, .98, .24 * j);
    mark(tip, fin, .086, .015, j ? FOAM : SUN, .91, .24 * j);
  }
  // The ridge of the back follows the turn of each vertebra.
  const r = (i: number) => .24 - .17 * i / 22;
  for (let i = 0; i < 22; i++) {
    mark(spine[i], spine[i + 1], r(i) + .032, r(i + 1) + .032, deep);
    const [a, b] = spine[i];
    const [c, d] = spine[i + 1];
    const f = r(i) * 1.85 / Math.hypot(a - c, b - d);
    if (i % 2 === 0) mark(spine[i], [c + (b - d) * f, d + (c - a) * f], r(i) * .68, .018, crest);
  }
  for (let i = 21; i >= 0; i--) {
    const [a, b] = spine[i];
    const [c, d] = spine[i + 1];
    mark(spine[i], spine[i + 1], r(i), r(i + 1), scale);
    mark([a - .046, b + .075], [c - .046, d + .075], r(i) * .61, r(i + 1) * .36, 0xa2eed4);
    if (i % 2) mark([a, b], [a + r(i) * .52, b - r(i) * .56], .055, .021, SUN, .9);
  }
  for (const i of [5, 15]) {
    const [a, b] = spine[i];
    const side = i === 5 ? -1 : 1;
    const wrist: Point = [a + side * (.73 + .15 * flap), b - .24];
    mark([a, b], wrist, .107, .08, 0x5fb9a1, 1, side * .18);
    for (const claw of [-1, 0, 1]) mark(wrist, [wrist[0] + .29 * side, wrist[1] - .14 + .17 * claw], .061, .014, GOLD);
  }
  // Forked horns, flared cheek and pale jaws. The two whiskers move after the head.
  for (const sign of [-1, 1]) {
    const brow = at(.42 + sign * .13, sign * .15);
    mark(brow, at(.93 + .31 * sign, .91 + sign * .1), .104, .027, crest, 1, .1);
    mark(at(.68 + .21 * sign, .42 + sign * .11), at(.56 + sign * .21, .8 + sign * .14), .074, .019, SUN);
    mark(brow, at(1.06, .13 + sign * .42), .19, .02, 0x96e7c7, 1, sign * .13);
    mark(at(.1, -.1), at(-.96, -.42 + sign * .32 + .2 * Math.sin(t * 9 + sign)), .056, .014, GOLD, 1, .46 * sign);
  }
  mark(at(.48, -.14), at(.09, -.12), .34, .163, deep);
  mark(at(.48, -.06), at(.03, -.015), .274, .11, 0x65d3ac);
  mark(at(.05, -.26), at(.43, -.27), .06, .13, SUN, .96, -.08);
  mark(at(.3, .035), at(.56, .13), .13, .02, INK);
  mark(at(.3, .038), at(.37, .05), .066, .08, GOLD);
}

/** A strand caught on a hairpin. The robe drips, but the sitter never opens his eyes. */
function adept(mark: Stroke, x: number, y: number, t: number) {
  const at = swing(x, y, .105 * Math.sin(t * 5.14) * smooth((3.1 - t) / .56));
  const [silk, fold, cuff] = [0x8183bd, 0x38375b, 0xdedcec];
  const breeze = Math.sin(t * 5.28) * .19;
  mark(at(0, -1.95), at(.04, -2.36), 2.18, 1.72, 0xffd693, .16, 0, 1);
  for (const side of [-1, 1]) {
    const knee = at(1.21 * side, -2.75);
    const elbow = at(.86 * side, -2.22);
    mark(at(.12 * side, -.45), at(1.43 * side + breeze, -2.4), .22, .035, INK, 1, .24 * side);
    mark(at(.29 * side, -1.28), knee, .41, .39, fold, 1, -.12 * side);
    mark(at(.19 * side, -1.37), elbow, .38, .32, silk, 1, .11 * side);
    mark(elbow, at(1.09 * side + breeze, -2.91), .31, .21, cuff, .87);
    mark(at(.05, -2.96), knee, .45, .37, fold, 1, -.05 * side);
    mark(at(-.12, -2.75), knee, .3, .32, silk, 1, -.12 * side);
    mark(knee, at(-.6 * side, -2.53), .24, .12, cuff, .97, .12 * side);
    mark(knee, at(.52 * side, -2.94), .064, .031, GOLD, .96);
  }
  mark(at(0, -1.34), at(0, -2.35), .46, .51, fold);
  mark(at(-.32, -1.21), at(.33, -2.1), .18, .12, cuff);
  mark(at(.32, -1.21), at(-.36, -2.16), .14, .12, LINEN);
  mark(at(-.57, -2.17), at(.52, -2.17), .09, .084, OCHRE, 1, -.06);
  for (const side of [-1, 1]) {
    const wrist = at(side * .2, -1.95);
    mark(at(.84 * side, -2.16), wrist, .27, .19, silk, 1, -.18 * side);
    mark(at(.62 * side, -2.17), wrist, .155, .19, cuff, 1, -.08 * side);
    mark(wrist, at(0, -1.89), .111, .12, 0xe6ae70);
    mark(at(.07 * side, -1.91), at(0, -1.59), .103, .04, SUN);
  }
  for (const side of [-1, 1]) {
    mark(at(side * .38, -2.16), at(side * 1.76 + breeze, -2.64 + side * breeze), .087, .021, fold, .95, side * .18);
    mark(at(side * .39, -2.12), at(side * 1.76 + breeze, -2.63 + side * breeze), .046, .011, GOLD, .82, side * .18);
  }
  mark(at(0, -.95), at(0, -.56), .43, .46, INK);
  mark(at(0, -.12), at(0, -.29), .22, .26, INK);
  mark(at(-.42, -.24), at(.49, -.07), .052, .08, GOLD);
  mark(at(-.08, -.78), at(-.12, -1.15), .36, .175, 0xe7ad77);
  mark(at(-.34, -.56), at(.25, -.68), .127, .046, INK, 1, -.09);
  for (const side of [-1, 1]) mark(at(side * .22 - .085, -.9), at(side * .09 - .085, -.9), .045, .026, INK, .95);
}

function prize(brush: ReturnType<typeof createBrush>, { caught, t }: Fishing) {
  if (!caught || !caught.show || t < .34) return;
  const { what, x, y } = caught;
  const mark = brush.scaled(1, caught.show);
  if (what === 'fish') fish(mark, x, y, t);
  if (what === 'shoe') shoe(mark, x, y, t);
  if (caught.what === 'sword') sword(mark, x, y, caught.angle, caught.trail, t);
  if (what === 'star') star(mark, x, y, t);
  if (what === 'wyrm') wyrm(mark, x, y, t);
  if (what === 'adept') adept(mark, x, y, t);
}

/** A strand of silk against the trees, with a vermilion and ivory quill on it. */
function line(mark: Stroke, floats: Point[], tip: Point, base: Point, end: Point, slack: number, light: number) {
  if (tip[1] < FLOAT[1] && end[1] <= FLOAT[1]) return;
  const distance = Math.hypot(tip[0] - base[0], tip[1] - base[1]);
  const stem = between(base, tip, .92 / Math.max(1, distance));
  mark(tip, stem, .041, .038, 0xffedc4, .94, slack * smooth(distance / 3));
  mark(base, end, .034, .026, 0xe3ece0, .84);
  mark(base, stem, .12, .071, INK);
  mark(base, stem, .077, .058, SUN);
  const belly = between(base, stem, .34);
  if (stem[1] > FLOAT[1] || base[1] > FLOAT[1]) floats.push(belly);
  mark(belly, belly, .43, .43, 0xffac42, .48 * light, 0, 1);
  mark(base, belly, .12, .186, RED);
  mark(belly, between(base, stem, .61), .18, .117, 0xff6022);
  mark(between(base, stem, .24), between(base, stem, .45), .055, .041, 0xffca68);
  mark(between(base, stem, .84), stem, .096, .074, 0xff5a25);
}

function lines(mark: Stroke, floats: Point[], { man, other, what, bob, t, lead, hook, tug }: Fishing) {
  const tip = man.rod(1);
  if (what !== 'angler') {
    const base = between(bob, between(hook, tip, .18), lead);
    line(mark, floats, tip, base, between(base, hook, lead), .15 * (1 - lead - tug), tug);
    return;
  }
  if (other) {
    const far = other.rod(1);
    const surprise = smooth((t - 2.34) / .39);
    const end = between([NEAR_FLOAT[0], NEAR_FLOAT[1] - .49 * smooth(1 - Math.abs(t - 2.28) / .22)], man.hat(0, 1), surprise);
    line(mark, floats, far, between(end, far, .23 * surprise), end, -.19 * (1 - surprise), 0);
    const knot = other.hat(0, 1);
    const pull = smooth((t - .39) / .22);
    line(mark, floats, tip, between(bob, between(knot, tip, .23), pull), knot, .1 * (1 - pull), tug);
  } else {
    const [x, y] = between(NEAR_FLOAT, bob, lead);
    const cast: Point = [x, y + 2.14 * Math.sin(lead * Math.PI)];
    line(mark, floats, tip, cast, cast, (1 - lead) * .91 + .15, 0);
  }
}

/** A glint runs along the near edge of the broken ring, leaving only a thread on the far one. */
function ring(mark: Stroke, [x, y]: Point, age: number, strength: number) {
  if (age < 0 || age >= 1.6) return;
  const radius = (.19 + 3.15 * (1 - (1 - age / 1.6) ** 2)) * strength;
  const show = smooth(age / .12) * smooth(1 - age / 1.6);
  const on = (a: number, drop = 0): Point => [
    x + Math.cos(a) * radius - .26 * age, y + Math.sin(a) * .31 * radius + .045 * Math.cos(3 * a + age * 4) - drop,
  ];
  for (let i = 0; i < 9; i++) {
    const a = i * TURN / 9 + age * .19;
    const b = a + .47 + .24 * chance(i);
    const width = .043 + .039 * chance(i, 2);
    const alpha = show * (.64 + .34 * Math.sin(a * 3 + age * 6));
    const bend = -.015 * radius / (.29 + .71 * Math.abs(Math.sin((a + b) / 2)));
    mark(on(a, .074), on(b, .074), width, .041, INK, .7 * alpha, bend, .44);
    mark(on(a), on(b), width * 1.34, .026, 0xdbffff, alpha, bend, .57);
  }
}

function splash(mark: Stroke, x: number, t: number, force: number) {
  if (t < 0 || t > 1.8) return;
  ring(mark, [x, FLOAT[1]], t, 1.28 * force);
  ring(mark, [x, FLOAT[1]], t - .18, .88 * force);
  for (let i = 0; i < 17; i++) {
    const age = t - .13 * chance(i, 3);
    const u = (i % 2 ? 1 : -1) * (1.4 + 3 * chance(i, 7)) * force;
    const v = (5 + 6.8 * chance(i, 9)) * force;
    const drop = (s: number): Point => [x + u * (s + .07), FLOAT[1] + s * (v - 16 * s)];
    if (age < 0 || age > v / 16) continue;
    const size = .06 + .041 * chance(i, 1);
    mark(drop(age), drop(Math.max(age * .45, age - .058)), size, .014, FOAM, .91);
  }
}

/** The dark body, the linen and the straw hat, drawn out in flecks of colour by the current. */
function reflection(mark: Stroke, { x, y, hat, side }: Elder, clock: number) {
  const bank = side > 0 ? smooth(1 - x / 2.1) : 0;
  const surface = mix(FLOAT[1], -.65, bank);
  const [head, high] = hat(0, .32);
  const light = smooth((high - surface + .7) / 1.5);
  if (!light) return;
  mark([x - .94, surface], [x + .82, surface], .72, .61, INK, .39 * light, -.085, 1);
  for (let i = 0; i < 15; i++) {
    const depth = i / 14;
    const flicker = Math.sin(i * 2.1 - 4 * clock);
    const reach = .26 + .56 * chance(i, 13) + .15 * flicker;
    const cx = mix(x, head, depth) + .42 * Math.sin(i * 8.4 - clock * 2.1);
    const cy = surface - .53 * (mix(y, high, depth) - surface) + .063 * flicker;
    if (cy > surface) continue;
    const tone = i >= 13 ? GOLD : i >= 9 ? LINEN : side > 0 ? JADE : OCHRE;
    mark([cx - reach, cy], [cx + reach * .82, cy + .069], .14, .029, tone, (.145 + .114 * flicker) * light, .05 * flicker, .61);
  }
}

function water(mark: Stroke, { what, bob, man, other, t, ripple, landed, tug, caught }: Fishing, clock: number) {
  reflection(mark, man, clock);
  if (other) reflection(mark, other, clock);
  const [x, y] = bob;
  if (!what || t < .4 || landed >= 0) {
    mark([x - .49, FLOAT[1]], [x + .45, FLOAT[1]], .052, .028, FOAM, .74, -.04);
    // On a bite the sun catches the wet red tip even when the bulb is under.
    const tip: Point = [x, y + .76];
    mark(tip, tip, .69, .69, 0xffb347, .48 * tug, 0, 1);
    mark([x - .21, y + .75], [x + .21, y + .79], .081, .025, SUN, tug);
    for (let i = 0; i < 5; i++) {
      const r = x + .08 * Math.sin(i * 4 + clock * 6);
      mark([r - .11, y - .12 - i * .158], [r + .17, y - .1 - i * .158], .087, .038, i % 2 ? GOLD : RED, (.64 - i * .11) * (1 - tug));
    }
  }
  for (const when of [0, .69, 1.54]) if (ripple >= when) ring(mark, FLOAT, ripple + t - when, 1);
  ring(mark, FLOAT, landed, .79);
  if (!what) return;
  const pair = what === 'angler';
  splash(mark, FLOAT[0], t - (pair ? .63 : .41), pair ? 1.35 : .89);
  if (pair) {
    ring(mark, NEAR_FLOAT, t - 1.87, .74);
    splash(mark, NEAR_FLOAT[0], t - 6.04, 1.16);
    splash(mark, FLOAT[0], t - 6.2, 1.08);
    splash(mark, NEAR_FLOAT[0], t - 7.32, 1.01);
  }
  if (what === 'wyrm') splash(mark, 7.41, t - 3.39, 1.15);
  if (what === 'fish' || what === 'shoe') splash(mark, 7.26, t - 3.27, what === 'fish' ? 1 : .74);
  if (!caught) return;
  const { x: u, y: v, show } = caught;
  if (what === 'star' || what === 'sword') {
    const glow = what === 'star' ? 0xffc052 : 0x84e6ff;
    const bright = show * smooth((t - .3) / .4);
    mark([u - 1.57, FLOAT[1]], [u + 1.59, FLOAT[1]], 1.35, 1.4, glow, bright * .21, 0, 1);
    for (let i = 0; i < 11; i++) {
      const flick = Math.sin(clock * 7 + i * 2.2);
      const reach = .13 + .33 * chance(i, 6);
      const cx = u + .38 * flick;
      const cy = FLOAT[1] + .8 - i * .23;
      mark([cx - reach, cy], [cx + reach, cy + .05], .117, .015, glow, bright * (.43 + .32 * flick), -.04 * flick, .73);
    }
  } else if (t > .58 && t < 3.21) {
    for (let i = 0; i < 3; i++) {
      const s = (t * 1.71 + i * .32) % 1;
      const cx = u + (what === 'shoe' ? .96 : 0) + .36 * Math.sin(11 * t + i);
      const cy = v - 1.26 - s * s * 5;
      if (cy > FLOAT[1]) mark([cx, cy], [cx, cy + .24 * s], .063, .014, FOAM, .85);
    }
  }
}

const [east, north] = BANK;
const INLET: Extent = [east - 3, north - 8, east + 26, north + 16];

export function createFishing({ device, surroundings: textures, discover }: Palette) {
  let brush: ReturnType<typeof createBrush> | undefined;
  const floats: Point[] = [];
  let bite = -1;
  let catching: ReturnType<typeof catches> | undefined;
  let haul: Haul | undefined;
  const tap = (clock: number) => {
    // The moment of the first strike decides in what order the shoal bites.
    catching ??= catches(clock);
    haul = { at: clock, bite, what: catching.next().value };
    bite = -1;
  };
  return {
    /** Even a quiet float keeps a tap from clearing the choice. Only a bite can start a haul. */
    under([x, y]: Point, room: number) {
      if (!floats.some(([u, v]) => Math.hypot(x - east - u, y - north - v) < .92 + room)) return undefined;
      return bite < 0 ? {} : { tap };
    },
    paint(draw: Draw, frame: Frame) {
      const { look, clock } = frame;
      floats.length = 0;
      const amount = inSight(frame, INLET, 6);
      if (!amount) haul = undefined;
      if (!amount || !device.ready('fishing')) return;
      brush ??= createBrush(device, 384);
      const origin = look.on(BANK);
      const pose = fishingAt(clock, haul);
      const { man, other, what } = pose;
      bite = what ? -1 : pose.bite;
      if (haul && !what) discover();
      const mark = brush.scaled(1);
      stone(mark);
      lines(mark, floats, pose);
      // Keep a second click at the strike from zooming as the line lifts clear.
      if (what && pose.t < .5) floats.push(pose.bob);
      if (amount <= .5) floats.length = 0;
      if (other) robe(mark, other, clock);
      robe(mark, man, clock);
      if (other) head(mark, other, clock);
      head(mark, man, clock);
      prize(brush, pose);
      draw({ pipeline: 'fishing', ...brush.take(), textures, numbers: { origin, amount, water: FLOAT[1] } });
      water(brush.scaled(1), pose, clock);
      draw({ pipeline: 'fishing', ...brush.take(), textures, numbers: { origin, amount, water: -9 } });
    },
  } satisfies Drawing;
}
