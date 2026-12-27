import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { holds, overlap } from '../art/ground';
import { carrierOf } from '../life/isles';
import { presence } from '../life/living';
import { LEDGE, practiceAt } from '../life/practice';
import { chance, smooth, TURN } from '../math';
import type { Cutouts } from './cutouts';
import type { Device } from './device';
import type { Frame } from './look';
import { QUAD } from './meshes';
import { lengthOf } from './pipelines';
import type { Draw, DrawCall } from './recorder';

type Practice = ReturnType<typeof practiceAt>;
type Stroke = (from: Point, to: Point, root: number, tip: number, ink: number, opacity?: number, bend?: number, wet?: number) => void;
const [INK, BLUE, GREY, SILK, SUN, BRASS, TIE] = [0x1b293b, 0x325069, 0x7897a6, 0xd6e1de, 0xfff3d5, 0xcda363, 0xab4530];

/** From the feet or the middle of the blade. As he turns towards us the blade runs down the oblique plane. */
function axes([x, y]: Point, facing: number, pitch: number, scale: number) {
  const [cos, sin] = [scale * Math.cos(pitch), scale * Math.sin(pitch)];
  const down = .36 * (1 - facing * facing);
  return (forward: number, up: number): Point => {
    const along = forward * cos - up * sin;
    return [x + facing * along, y + forward * sin + up * cos - down * along];
  };
}

/** A blue-grey coat over an unbleached robe. The rim of the sleeves and the left folds catch the same sun as the pine. */
function disciple(stroke: Stroke, pose: Practice, size: number) {
  const { feet, time, facing, turn, balance, crouch, lean, gaze, front, back, wind, scramble, glance } = pose;
  const on = axes(feet, facing, balance, size);
  const flutter = Math.sin(2 * TURN * time);
  const hip = -.22 * crouch - .42 * Math.sin(lean);
  const high = 1.75 - .98 * crouch;
  const waist = on(hip, high);
  const chest = axes(waist, facing, balance - lean, size);
  const head = axes(chest(.025, 1.58), facing * (1 - 2 * glance), balance - gaze, size);

  // The hands lead. The heavy cuffs hang from them, even when he throws his arms up.
  function sleeve(side: number, reach: number) {
    const angle = reach + side * scramble * .56 * Math.sin(23 * time);
    const [x, y] = chest(side * .14, 1.02);
    const arm = axes([x + side * .31 * turn * size, y], (facing + .38 * turn) * side, balance * side + angle, size);
    const shoulder = arm(0, 0);
    const elbow = arm(-.11, -.58);
    const hand = arm(.23, -1.26);
    const cuff = arm(.15, -1.05);
    const hem: Point = [cuff[0] + (side * .28 * turn - facing * (.08 + .33 * wind)) * size, cuff[1] - (.25 + .36 * Math.sin(angle)) * size];
    stroke(shoulder, elbow, .24, .28, BLUE);
    stroke(elbow, hem, .29, .14, BLUE);
    stroke(hem, cuff, .16, .23, GREY);
    stroke(shoulder, hem, .16, .073, side > 0 ? SILK : GREY, 1, .07);
    stroke(elbow, hand, .235, .082, BLUE);
    stroke(arm(.06, -.07), arm(.09, -.92), .175, .16, SILK, 1, .064);
    stroke(hem, arm(.13, -.98), .038, .125, SILK);
    stroke(arm(.12, -.08), arm(.28, -1.1), .082, .043, SUN, 1, .085);
    stroke(arm(.12, -1.06), arm(.24, -1.23), .08, .066, INK);
    stroke(arm(.08, -1.15), arm(.25, -1.1), .036, .029, BRASS);
    stroke(hand, arm(.34, -1.46), .087, .05, 0xd79768);
    stroke(arm(.28, -1.37), arm(.35, -1.52), .048, .018, SUN);
  }

  sleeve(-1, back);
  for (const side of [-1, 1]) {
    const step = (.47 + .19 * crouch + scramble * (.22 + .2 * flutter)) * side;
    const knee = on(step * .64 + .71 * crouch, high * .52 + .24 * crouch);
    const lift = scramble * (.28 - side * .28 * flutter);
    const boot = on(step, .165 + lift);
    stroke(waist, knee, .21, .19, INK);
    stroke(knee, boot, .16, .108, BLUE);
    stroke(boot, on(step + .265, .14 + lift), .136, .087, INK);
  }

  // The split skirt opens in the wind. Its long panels run to points past the shins.
  const flap = .12 * flutter + .08 * Math.sin(TURN * time);
  const tail = on(-.88 - 1.48 * wind, .43 + wind * (.77 + flap));
  const [heel, height] = on(-.67 - .66 * wind, .35 + wind * .36);
  const fold: Point = [heel - .42 * turn * size, height];
  const knee = on(.47 + .46 * crouch, .83);
  stroke(chest(0, .38), on(-.29, .67), .42, .46, INK, .94);
  stroke(chest(-.18, .31), tail, .36, .038, INK, 1, -.23);
  stroke(waist, fold, .37, .13, BLUE, 1, -.15);
  stroke(chest(.06, .26), knee, .26, .24, BLUE, 1, -.08);
  stroke(knee, on(.66, .29), .24, .06, BLUE);
  stroke(chest(.21, .06), knee, .17, .13, SILK, 1, -.07);
  stroke(chest(.28, .22), on(.66 + .4 * crouch, .58), .087, .03, SUN, 1, -.13);
  stroke(chest(-.1, .09), on(-.13 - .47 * wind, .48), .27, .31 + .26 * turn, GREY);
  stroke(chest(.08, .08), on(.17 - wind * .38, .26), .209, .088, SILK, 1, -.08);
  stroke(chest(.04, .06), fold, .19, .04, SILK, .93, -.07);
  stroke(chest(-.12, .12), tail, .17, .018, GREY, 1, -.17);
  stroke(chest(-.17, .07), on(-1.03 - wind, .48 + wind * .5 + flap), .088, .018, SILK, 1, -.1);
  stroke(chest(-.03, -.11), on(-.38 - wind, .46 + .27 * wind), .073, .017, BLUE, .9, -.04);
  stroke(chest(.13, -.08), on(.01 - .09 * wind, .45), .065, .012, SUN);

  stroke(waist, chest(0, 1.05), .33, .43, BLUE);
  stroke(chest(.02, .1), chest(.05, 1.13), .25, .32, GREY);
  stroke(chest(-.23, 1.24), chest(.24, .21), .165, .126, SILK);
  stroke(chest(.28, 1.21), chest(-.22, .24), .121, .17, BLUE);
  stroke(chest(.22, 1.19), chest(-.03, .72), .076, .036, SUN);
  stroke(chest(-.31, .16), chest(.32, .14), .135, .122, INK);
  stroke(chest(-.28, .19), chest(.31, .17), .069, .04, BRASS);
  stroke(chest(-.31, .07), chest(.22, .08), .058, .026, TIE);
  stroke(chest(-.23, .12), on(-.87 - 1.22 * wind, .84 + .69 * wind + flap), .069, .007, TIE, 1, -.2);
  sleeve(1, front);

  // Bound hair and the two ends of a russet tie, drawn a beat apart.
  const knot = head(-.12, .35);
  const stream = .85 + .83 * wind;
  const aside = axes(knot, facing, balance - gaze * .28, size);
  const ribbon = aside(-stream, -.19 + .13 * Math.sin(1.25 * TURN * time));
  stroke(knot, ribbon, .086, .057, TIE, 1, -.12);
  stroke(ribbon, aside(-stream - .74, -.24 + .17 * flutter), .065, .007, TIE, 1, .12);
  stroke(knot, aside(-.92, -.43 + .16 * flutter), .05, .009, 0xe07e46, 1, .11);
  stroke(head(-.17, .11), aside(-.33 - .79 * wind, -1.19 + wind * .63), .18, .019, INK, 1, .11);
  stroke(head(-.03, .12), head(.01, -.28), .34, .245, INK);
  stroke(head(.11, .012), head(.16, -.3), .218, .129, 0xd9a478);
  stroke(head(.23, .01), head(.34, -.18), .067, .033, SUN);
  stroke(head(.27, -.087), head(.145, -.084), .043, .026, INK);
  stroke(head(-.12, .07), head(.18, .22), .236, .147, INK);
  stroke(head(.27, .14), head(.01, -.2), .079, .022, INK);
  stroke(knot, head(-.16, .52), .16, .153, INK);
  stroke(head(-.27, .32), head(.047, .38), .058, .04, BRASS);
  stroke(head(-.15, .6), head(-.04, .54), .052, .019, SUN);
  stroke(head(-.16, .19), head(.15, .28), .056, .026, GREY, .9, -.034);
}

/** Tempered steel, the white ridge of the blade, and a short glimmer in the mist behind it. */
function blade(stroke: Stroke, pose: Practice, size: number) {
  const { sword, facing, pitch, light, time, wind, wake: [dx, dy] } = pose;
  const on = axes(sword, facing, pitch, size);
  const point = on(3.34, 0);
  const guard = on(-1.4, 0);
  const pommel = on(-2.36, 0);
  const hair = on(-2.83 - .2 * wind, -.26 + .15 * Math.sin(3 * TURN * time));
  const trail = light * smooth(-dx * facing / 3);
  if (trail > 0) {
    const end: Point = [pommel[0] + dx, pommel[1] + dy];
    const bow = facing * (dy * Math.cos(pitch) - dx * facing * Math.sin(pitch)) * .19;
    stroke(pommel, end, .42, .06, 0x90d6ff, .43 * trail, bow, 1);
    stroke(pommel, end, .068, .008, 0xedfdff, .83 * trail, bow);
    stroke(guard, [end[0], end[1] + .39], .051, .003, 0xc4eaff, .63 * trail, bow - .19);
  }
  stroke(guard, point, .97, .61, 0x81ceff, light * .53, 0, 1);
  stroke(guard, point, .15, .024, 0x23455d);
  stroke(on(-1.29, .044), point, .098, .021, 0x99dbed);
  stroke(on(-1.34, .082), on(3.48, .01), .069, .046, 0xf3ffff);
  stroke(guard, point, .21, .09, 0xe0faff, light * .94, 0, 1);
  stroke(pommel, guard, .08, .1, INK);
  stroke(pommel, on(-2.12, .01), .09, .042, BRASS);
  stroke(on(-1.53, -.32), guard, .056, .11, INK);
  stroke(on(-1.53, .32), guard, .056, .11, INK);
  stroke(on(-1.5, -.28), on(-1.49, .29), .047, .033, BRASS, 1, .065);
  stroke(guard, on(-1.26, .01), .092, .053, SUN);
  stroke(pommel, hair, .032, .055, TIE, .86, -.085);
  stroke(hair, on(-3.25, -.28 + .13 * Math.sin(3 * TURN * time - 1)), .06, .005, TIE, .82, .056);
  const pass = (time * 1.5) % 1;
  const glint = on(-1.1 + 4.2 * pass, .08);
  stroke(glint, glint, .55, .55, 0xf6ffff, light * Math.sin(pass * Math.PI), 0, 1);
}

/** The cloud closes over the diver, throwing small shreds of sunlit mist to either side. */
function spray(stroke: Stroke, age: number) {
  if (age < 0 || age > 1.8) return;
  for (let i = 0; i < 14; i++) {
    const side = i % 2 ? -1 : 1;
    const t = age - chance(i, 7) * .2;
    if (t <= 0) continue;
    const x = -15.6 + (side * (1 + chance(i, 3) * 5.7) - .86) * t;
    const y = -6.1 + (2 + chance(i, 2) * 8) * t - 4.8 * t * t;
    const width = .86 + t * (.8 + chance(i, 5)) + chance(i, 4);
    const air = smooth(t / .2) * smooth((1.55 - t) / 1.3);
    const end: Point = [x + side * width * 1.5, y + (chance(i, 6) - .5) * 3];
    stroke([x, y - .72], end, width, .42, 0x7896ac, .27 * air, .47 * side, 1);
    stroke([x, y], end, width, .22 + width * .13, 0xf6fbff, .46 * air, .85 * side, 1);
  }
}

/** The figure, the sword and the spray together are a single draw. Refill the same rows on each visit. */
function createBrush(device: Pick<Device, 'mesh'>) {
  const brush = device.mesh({ row: 'corner', data: QUAD }, { row: 'brush' });
  const marks = new Float32Array(128 * lengthOf('brush'));
  let end = 0;
  let size = 1;
  const stroke: Stroke = ([x, y], [u, v], root, tip, ink, opacity = 1, bend = 0, wet = 0) => {
    marks[end++] = x;
    marks[end++] = y;
    marks[end++] = u;
    marks[end++] = v;
    marks[end++] = root * size;
    marks[end++] = tip * size;
    marks[end++] = bend * size;
    marks[end++] = wet;
    marks[end++] = (ink >> 16) / 255;
    marks[end++] = ((ink >> 8) & 255) / 255;
    marks[end++] = (ink & 255) / 255;
    marks[end++] = opacity;
  };

  return (pose: Practice) => {
    const { feet, impact, far, light } = pose;
    end = 0;
    size = 1 - .35 * far;
    const shadow = 1 - smooth(Math.hypot(...feet) / 3);
    stroke([-.56, -.08], [1.32, -.02], .25, .35, INK, .71 * shadow, 0, 1);
    stroke([-.6, .02], [.93, 0], .36, .31, 0xb0f1ff, .41 * shadow * light, 0, 1);
    blade(stroke, pose, size);
    disciple(stroke, pose, size);
    spray(stroke, impact);
    return { mesh: brush, stream: marks.subarray(0, end) };
  };
}

type Island = Pick<ReturnType<Cutouts['lay']>, 'sheet' | 'settled'>;

/** Begin with the first attempt when the reader stops by the ledge. Keep the same start if they pan after him. */
export function createPractice(device: Pick<Device, 'mesh' | 'ready'>, textures: DrawCall<'practice'>['textures']) {
  const peak = carrierOf(LEDGE);
  const [east, north] = LEDGE;
  const valley: Extent = [east - 70, north - 16, east + 6, north + 15];
  let begun: number | undefined;
  let brush: ReturnType<typeof createBrush> | undefined;

  return (draw: Draw, { look, clock, moving, passing }: Pick<Frame, 'look' | 'clock' | 'moving' | 'passing'>, laid: readonly Island[]) => {
    const amount = presence(look.scale * 5.6);
    if (!amount || passing || !overlap(look.ground, valley)) {
      begun = undefined;
      return;
    }
    if (begun === undefined && (moving || !holds(look.ground, LEDGE))) return;
    if (!peak || !laid.some(({ sheet, settled }) => sheet === peak.sheet && settled === 1) || !device.ready('practice')) return;
    begun ??= clock;
    brush ??= createBrush(device);
    const pose = practiceAt(clock - begun);
    const [dx, dy] = peak.move(clock);
    const origin = look.on([east + dx, north + dy]);
    draw({ pipeline: 'practice', ...brush(pose), textures, numbers: { origin, far: pose.far, amount: amount * smooth((clock - begun) / .45) } });
  };
}
