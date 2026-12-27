import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { holds, overlap } from '../art/ground';
import { presence } from '../life/living';
import { BEND, footAt, lastPetal, LAST_STEP, lowerPath, peachesAt, REST, ROUND, type Traveller } from '../life/peaches';
import { chance, mix, smooth, TURN } from '../math';
import { createBrush, type Stroke } from './brush';
import type { Device, Mesh } from './device';
import type { Frame } from './look';
import type { Draw, DrawCall } from './recorder';

const VERMILION = { dark: 0x622238, shade: 0x9e2f3c, silk: 0xdc493b, light: 0xff9172, lining: 0xffded0 };
const JADE = { dark: 0x142f43, shade: 0x18546a, silk: 0x26818b, light: 0x72bdba, lining: 0xe1f3e5 };
const [INK, GOLD, SUN, SKIN] = [0x242134, 0xefaf65, 0xffefce, 0xe7a278];
type Brush = ReturnType<typeof createBrush>;

/** A wide sleeve falls from the arm. Its trailing corner keeps moving after the wrist turns. */
function sleeve(stroke: Stroke, pose: Traveller, side: number) {
  const { leading, old, at, lean, shoulder, hand, scale, t, hands } = pose;
  const { dark, shade, silk, light, lining } = leading ? VERMILION : JADE;
  const start = at(lean + side * .19, shoulder);
  const end = hand(side);
  const joined = end === hands;
  const along = (share: number, dx = 0, dy = 0): Point => [
    mix(start[0], end[0], share) + scale * dx, mix(start[1], end[1], share) + scale * dy,
  ];
  const elbow = along(.46, -.09, -.18);
  const cuff = along(.8);
  const corner = along(.68, old ? -.14 : -.56, (joined ? -.41 : -.83) + .09 * Math.sin((old ? 4 : 9) * t + side));
  stroke(start, elbow, .29, .3, dark);
  stroke(elbow, corner, .31, .11, dark, 1, -.08);
  stroke(corner, cuff, .15, .25, shade);
  stroke(elbow, cuff, .29, .23, silk);
  stroke(elbow, corner, .22, .045, silk, 1, -.08);
  stroke(start, along(.67, 0, -.18), .225, .16, silk, 1, -.11 * side);
  stroke(start, along(.79, 0, .09), .14, .055, light, 1, -.07 * side);
  stroke(along(.05, -.04, .15), along(.56, 0, .05), .064, .024, lining, 1, -.06 * side);
  stroke(corner, along(.79, 0, .04), .044, .09, lining, 1, -.08);
  stroke(along(.77, 0, -.18), along(.85, 0, .1), .064, .047, GOLD);
  stroke(along(.82), along(.94), .12, .075, dark);
  stroke(along(.9), end, .102, .073, SKIN);
  stroke(along(.92, 0, .047), end, .046, .037, SUN);
  if (!joined) stroke(end, along(1.08, 0, .05), .066, .023, SUN);
}

/** Vermilion has a flower pin and two flying ribbons. Jade has a high knot bound in gold. */
function hair(stroke: Stroke, pose: Traveller) {
  const { at, leading, old, t, lean, shoulder, glance, phase } = pose;
  const coat = leading ? VERMILION : JADE;
  const facing = leading ? 1 - 2 * glance : 1;
  const [shadow, hair, edge] = old ? [0x746582, 0xeae3dd, 0xfffbed] : [0x201c2c, 0x302637, 0x776079];
  const tilt = old ? .14 - .16 * glance : 0;
  const head = (right: number, up: number) => at(lean + .15 + .13 * facing + right, shoulder + .61 - tilt + up);
  const knot = head(-.14 * facing, leading ? .29 : .385);
  const wind = old ? .1 : 1 - glance * .22;
  const wave = old ? .065 * Math.sin(4 * t) : .18 * Math.sin(10 * t) + .09 * Math.cos(phase);
  const tail = head(-.64 - 1.48 * wind, -1.26 + .82 * wind + wave);
  stroke(head(-.15, .095), tail, .286, .04, shadow, 1, .27);
  stroke(head(-.14, .12), tail, .218, .016, hair, 1, .21);
  stroke(head(-.22, .14), head(-.61 - wind, -.85 + .35 * wind + wave), .08, .019, edge, .73, .22);
  stroke(head(-.19, .16), head(-.71 - wind * 1.65, -1.52 + 1.32 * wind - wave), .073, .008, hair, 1, .34);
  const tie = head(-.47 - 1.36 * wind, -.64 + .78 * wind + wave);
  stroke(knot, tie, .1, .055, coat.silk, 1, .18);
  stroke(tie, head(-.83 - 1.92 * wind, -.67 + .79 * wind - wave), .066, .009, coat.light, 1, -.115);
  if (leading) stroke(knot, head(-.75 - 1.16 * wind, -.99 + .76 * wind - wave), .065, .021, 0xf26751, .96, -.17);
  stroke(head(-.05, .13), head(.01, -.17), .38, .32, shadow);
  stroke(head(.1 * facing, .08), head(.18 * facing, -.32), .273, .16, SKIN);
  stroke(head(.25 * facing, .03), head(.38 * facing, -.14), .125, .049, SUN);
  stroke(head(.3 * facing, -.068), head(.15 * facing, -.05), .046, .03, INK);
  if (old && !leading) {
    stroke(head(.24, -.25), head(.16 + wave, -.93), .194, .018, hair, 1, .135);
    stroke(head(.32, -.25), head(.32, -.66), .062, .022, edge, 1, .068);
  }
  stroke(head(-.11 * facing, .07), head(.14 * facing, .21), .325, .21, hair);
  stroke(head(.2 * facing, .24), head(-.08 * facing, -.34), .084, .03, hair, 1, -.06 * facing);
  stroke(head(-.26, .17), head(.12, .31), .079, .035, edge, .94, .065);
  if (old) stroke(head(-.24, .12), head(.12 * facing, .2), .126, .058, edge, .95, .05);
  stroke(knot, head(-.19 * facing, leading ? .36 : .58), .222, .16, hair);
  stroke(head(-.27, .51), head(-.1, .54), .062, .016, edge, .94);
  stroke(head(-.36, .29), head(.095, .41), .067, .045, GOLD);
  if (leading) {
    stroke(head(-.33, .3), head(-.44, .39), .117, .082, VERMILION.silk);
    stroke(head(-.36, .34), head(-.49, .54), .068, .027, SUN);
    stroke(head(-.3, .29), head(-.41, .12 + wave), .038, .028, GOLD);
  }
}

function figure(brush: Brush, pose: Traveller) {
  const { leading, old, at, scale, shown, phase, rise, lean, shoulder, spring, t, slope } = pose;
  if (!shown) return;
  const stroke = brush.scaled(scale, shown);
  const { dark, shade, silk, light, lining } = leading ? VERMILION : JADE;
  const hip = 1.91 + rise;
  const waist = at(0, hip);
  const flap = (old ? .055 : .12) * Math.sin(t * (old ? 3.7 : 9.6)) + .08 * Math.sin(phase);
  const wind = old ? .13 : .88 + .23 * spring;
  stroke(at(-.78, -.78 * slope), at(.86, slope - .18), .36, .32, 0x382536, .42 - .22 * spring, 0, 1);
  sleeve(stroke, pose, -1);
  for (const side of [-1, 1]) {
    const { reach, lift, height } = footAt(pose, side);
    const knee = at(.43 * reach + .19 + .45 * lift, (hip + height) * .5);
    const ankle = at(reach, height + .08);
    if (lift < .1) stroke(at(reach - .13, height - .14), at(reach + .36, height - .11 + .31 * slope), .135, .12, dark, .63 * (1 - lift * 10) * (1 - spring), 0, 1);
    stroke(waist, knee, .25, .188, dark);
    stroke(knee, ankle, .171, .116, INK);
    stroke(ankle, at(reach + .31, height + .31 * slope - .11 - .19 * lift), .142, .089, INK);
    stroke(at(reach - .1, height + .25), at(reach + .08, height + .28), .047, .028, light);
  }

  // The skirt parts over the boots. The two weights of silk trail the stride by different amounts.
  const swing = Math.cos(phase);
  const tip = at(-.71 - 1.62 * wind, .38 + .91 * wind + flap + rise);
  const fold = at(-.44 - .92 * wind, .33 + .65 * wind - flap + rise);
  const shin = at(.24 + .42 * Math.abs(swing), .47 + .23 * wind + rise + .35 * slope);
  const hem = at(-.14 + .24 * swing - .49 * wind, .61 + .22 * wind + rise);
  stroke(waist, hem, .38, .34, dark);
  stroke(waist, tip, .43, .04, dark, 1, .24);
  stroke(at(-.12, hip), fold, .42, .16, shade, 1, -.17);
  stroke(waist, shin, .365, .18, dark, 1, .12);
  stroke(at(.13, hip), shin, .26, .1, lining, 1, .09);
  stroke(waist, hem, .32, .25, lining, 1, -.14);
  stroke(at(.22, hip), at(.22 + .18 * swing, .53 + rise), .21, .06, light, 1, -.19);
  stroke(waist, at(-.31 - .64 * wind, .61 + rise), .36, .18, silk, 1, -.09);
  stroke(at(-.14, hip), tip, .28, .018, silk, 1, .18);
  stroke(at(-.28, hip), fold, .2, .043, light, 1, -.18);
  stroke(at(.12, hip), hem, .135, .037, shade, 1, -.12);
  stroke(at(.09, hip), shin, .081, .023, SUN, 1, -.02);
  stroke(at(-.32, hip), tip, .075, .02, lining, 1, .14);
  stroke(at(-.18, hip), fold, .066, .015, GOLD, .84, -.14);

  const collar = at(lean, shoulder);
  stroke(waist, collar, .351, .473, dark);
  stroke(waist, collar, .291, .414, silk);
  stroke(at(-.26, hip), at(lean - .24, shoulder + .04), .094, .152, light, 1, .08);
  stroke(at(lean - .19, shoulder + .21), at(.23, hip + .14), .176, .106, lining);
  stroke(at(lean + .27, shoulder + .17), at(-.11, hip + .11), .145, .218, shade);
  stroke(at(lean + .23, shoulder + .24), at(.01, hip + .37), .08, .038, SUN);
  stroke(at(-.31, hip + .1), at(.35, hip + .02), .134, .113, dark);
  stroke(at(-.33, hip + .15), at(.34, hip + .07), .047, .036, GOLD);
  stroke(waist, at(-.62 - 1.42 * wind, hip - .61 + flap), .081, .013, lining, 1, .22);
  sleeve(stroke, pose, 1);
  hair(stroke, pose);
}

/** A fleck of light on the curled side turns away as the petal rolls. */
function petal(stroke: Stroke, x: number, y: number, size: number, turn: number, shown: number) {
  const dx = size * Math.cos(turn);
  const dy = size * Math.sin(turn);
  const broad = .2 + .7 * Math.abs(Math.sin(turn * .64));
  stroke([x - dx, y - dy], [x + dx, y + dy], size * broad, .018, 0xf48bad, shown, .052);
  stroke([x - dx, y - dy + .046], [x + dx * .54, y + dy + .066], size * broad * .61, .023, 0xffe2e1, shown, .064);
}

/** Light catches the fallen flowers along the faint stretch of path in the shade. */
function underfoot(stroke: Stroke, t: number) {
  const light = smooth(t / .86) * smooth((9 - t) / 2.7);
  if (!light) return;
  for (let i = 3; i <= 22; i += 2) {
    const a = lowerPath(i);
    const b = lowerPath(i + 2);
    stroke(a, b, .56, .4, 0xe3b3a6, .3 * light, .04, 1);
    stroke(a, b, .16, .053, 0xffd5be, .14 * light, -.06, .68);
    for (let j = 0; j < 3; j++) {
      const [x, y] = lowerPath(i + chance(i, j) * 2);
      const offset = 1.02 * (chance(j, i) - .5);
      stroke([x, y + offset], [x + .15, y + offset + .03], .085, .02, 0xffb1c5, light * .57);
    }
  }
}

/** Each eddy leaves the moving sleeve, then floats free of it. */
function shakenLoose() {
  const petals = Array.from({ length: 72 }, (_, i) => {
    const red = i % 2 === 0;
    const when = .76 + (red ? 0 : .86) + 3.72 * i / 72;
    const [x, y] = peachesAt(when)[red ? 'red' : 'jade'].hand(i % 5 === 0 || (red && when > 2 && when < 3) ? 1 : -1);
    return { when, x, y, seed: chance(i, 12), size: .084 + chance(i, 36) * .112, high: chance(i, 20) };
  });
  return (stroke: Stroke, time: number) => {
    for (const { when, x, y, seed, size, high } of petals) {
      const age = time - when;
      const share = age / (1.48 + high * 1.27);
      if (share <= 0 || share >= 1) continue;
      const gust = Math.sin(Math.PI * share);
      const turn = age * (3 + seed * 4) + seed * TURN;
      const east = x + age * (seed * 3 - .63) - gust * (2.1 + seed * 1.5) + .55 * Math.sin(turn);
      const north = y + gust * (2.3 + 4.7 * high) - share * 2.6 + .43 * Math.cos(turn);
      petal(stroke, east, north, size, turn, smooth(age / .19) * smooth((1 - share) * 3.4));
    }
  };
}

function together(brush: Brush, { hands, scale, shown }: Traveller) {
  if (!hands) return;
  const stroke = brush.scaled(scale, shown);
  const [x, y] = hands;
  stroke([x - .15 * scale, y + .025], [x + .14 * scale, y + .055], .122, .095, SKIN);
  stroke([x - .08 * scale, y + .09], [x + .12 * scale, y + .08], .065, .043, SUN);
}

/** Stay for the start, then allow the reader to follow the couple up the slope. */
export function createPeaches(device: Pick<Device, 'mesh' | 'ready'>, quad: Mesh, textures: DrawCall<'peaches'>['textures']) {
  const [east, north] = BEND;
  const grove: Extent = [east - 31, north - 13, east + 24, north + 20];
  let began: number | undefined;
  let brush: Brush | undefined;
  let petals: ReturnType<typeof shakenLoose> | undefined;

  return (draw: Draw, { look, clock, moving, passing }: Pick<Frame, 'look' | 'clock' | 'moving' | 'passing'>) => {
    const amount = presence(look.scale * 4.7);
    if (!amount || passing || !overlap(look.ground, grove)) {
      began = undefined;
      return;
    }
    const t = (began === undefined ? 0 : (clock - began) % ROUND) - REST;
    if (t < 0) {
      if (moving || amount < .5 || !holds(look.ground, BEND)) {
        began = undefined;
        return;
      }
      if (!device.ready('peaches', 'peachMist')) return;
      began ??= clock;
      return;
    }
    if (t > LAST_STEP) return;
    brush ??= createBrush(device, 384);
    petals ??= shakenLoose();
    const { red, jade, mist } = peachesAt(t);
    const origin = look.on(BEND);
    underfoot(brush.scaled(1), t);
    figure(brush, jade);
    figure(brush, red);
    together(brush, red);
    petals(brush.scaled(1), t);
    const last = lastPetal(red);
    if (last) petal(brush.scaled(1), last.x, last.y, .33, last.turn, last.shown);
    draw({ pipeline: 'peaches', ...brush.take(), textures, numbers: { origin, amount } });
    if (mist) {
      const [x, y] = origin;
      const [w, h] = [17 * look.scale, 12 * look.scale];
      draw({ pipeline: 'peachMist', mesh: quad, textures, numbers: { area: [x - w, y - h, 2 * w, 2 * h], since: t, amount: amount * mist } });
    }
  };
}
