import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { depthIn } from '../art/sites';
import { ferryAt, LANDING, TRAVELLERS } from '../life/ferry';
import { chance, mix, smooth } from '../math';
import { createBrush, type Stroke } from './brush';
import type { Device, Mesh } from './device';
import type { Encounter } from './encounter';
import type { Frame } from './look';
import type { Draw, DrawCall } from './recorder';
import { watchPath } from './walkers';

type Crossing = ReturnType<typeof ferryAt>;
type Boat = Crossing['boat'];
type Shadow = Crossing['shadows'][number];
type Brush = ReturnType<typeof createBrush>;

const [INK, SHALE, STEEL, SILVER, BONE] = [0x13161f, 0x282d38, 0x555e67, 0xa5b2b2, 0xe0dfcf];
const [OAK, BARK, RUSH, BRASS, GOLD, LIGHT] = [0x342620, 0x6d4b33, 0xb08b5b, 0xd2a25d, 0xffb656, 0xfff2bd];

/** The same contours on the stone, in the shallows and on deck. The crown lifts first,
 * drawing the shoulders out after it. The hems are the last to let go of the bank. */
function traveller(brush: Brush, i: number, time: number, shadow?: Shadow) {
  const { dress, feet, size } = TRAVELLERS[i];
  const { x = feet[0], y = feet[1], rise = 1, step = 0, seated = 0 } = shadow ?? {};
  const scale = shadow?.size ?? size;
  const mark = brush.scaled(scale);
  const hat = dress === 'straw';
  const child = dress === 'child';
  const waist = shadow ? INK : hat ? 0x454b4c : child ? 0x8b503d : 0x727f8c;
  const fold = shadow ? 0x1c222a : hat ? 0x776957 : child ? 0xb47b54 : 0xa8b6b8;
  const hem = shadow ? 0x49565b : hat ? 0xcab586 : child ? 0xe4b178 : BONE;
  const face = shadow ? SHALE : 0xd4ac86;
  const breeze = Math.sin(2.8 * time + i * 4.6);
  const bow = .027 * breeze + .073 * Math.abs(step) + .15 * seated;
  const arc = Math.sin(rise * Math.PI);
  const at = (u: number, v: number): Point => {
    const high = v - seated * Math.min(1, v / 2) * .64;
    const reach = u - bow * Math.max(0, v - 2) + .12 * step - seated * .38 * Math.sin(Math.PI * Math.min(1, v / 2.43));
    const eddy = .125 * Math.sin(5.5 * v + time * 3.4);
    return [
      x + scale * (reach - high * (.13 * (1 - rise) + arc * (.14 + .04 * v)) + (1 - rise) * eddy),
      y + scale * (high * mix(-.8, 1, rise) - arc * (u + .34 * v * (1 - v / 5))),
    ];
  };
  const band = at(0, 2.42);
  for (const side of [-1, 1]) {
    const toe = side * (.24 + .61 * step);
    const ankle = .14 + Math.max(0, side * step) * .27;
    mark(band, at(toe, ankle), .32, .16, INK);
    mark(at(toe + .08, ankle), at(toe - .36, ankle - .042), .14, .085, INK, 1, -.034);
  }

  // Long split skirt, crossed collar and a sleeve held to the chest.
  const wind = .13 * breeze + .35 * Math.abs(step);
  const end = at(.95 + wind, .32 + .22 * wind);
  mark(at(.04, 2.57), at(.05, .65), .49, .77, INK, 1, -.08);
  mark(band, end, .53, .059, waist, 1, -.21);
  mark(at(-.18, 2.51), at(-.57 - .25 * step, .32), .36, .21, waist, 1, -.09);
  mark(band, at(.19 + wind, .52), .39, .45, fold, 1, -.13);
  mark(at(.17, 2.31), end, .19, .032, fold, .94, -.19);
  mark(at(-.21, 2.34), at(-.34 - .2 * step, .31), .11, .02, hem, .83, -.13);
  mark(at(.2, 2.08), at(.44 + wind, .64), .075, .02, waist, 1, -.069);
  mark(at(.12, 2.15), at(.14 + wind, .5), .086, .033, hem, .74, -.12);
  mark(at(.52, 1.76), at(1.18 + wind, .42 + .24 * breeze), .057, .009, fold, .89, -.12);
  mark(at(-.37, 1.28), at(-.57, .43), .057, .014, hem, .73, -.08);
  mark(band, at(.02, 3.83), .41, .54, waist);
  mark(at(-.1, 2.59), at(-.26, 3.96), .27, .28, fold);
  mark(at(-.31, 4.06), at(.22, 2.47), .11, .064, hem, 1, -.092);
  mark(at(.21, 3.99), at(-.31, 2.67), .13, .07, waist);
  mark(at(-.44, 2.53), at(.49, 2.48), .18, .16, INK, 1, -.071);
  mark(at(-.41, 2.59), at(.42, 2.57), .057, .052, shadow ? SHALE : BRASS, 1, -.067);
  const hand = at(hat ? -1.03 : -.64, hat ? 2.97 : 2.73);
  mark(at(.14, 3.97), at(.34, 2.66), .35, .39, waist, 1, .14);
  mark(at(.37, 2.73), at(-.46, 1.81), .45, .24, waist, 1, .21);
  mark(at(-.46, 1.81), hand, .29, .15, fold, 1, .15);
  mark(at(.33, 3.9), at(.42, 2.57), .18, .29, fold, 1, .13);
  mark(at(.38, 2.56), hand, .29, .15, fold, 1, .21);
  mark(at(.4, 2.49), at(-.44, 1.79), .096, .024, hem, .81, .18);
  mark(at(.28, 3.98), at(-.11, 2.73), .11, .037, hem, .82, .19);
  mark(at(.08, 2.65), hand, .098, .052, hem, .91, -.08);
  mark(hand, at(hat ? -1.22 : -.79, hat ? 3.01 : 2.83), .14, .09, face);

  // The bamboo staff and pack are also recognisable upside down.
  if (hat) {
    mark(at(-1.4 - .24 * step, .03), at(-.99, 4.52), .052, .086, shadow ? INK : OAK, 1, -.047);
    mark(at(-1.23, 2.81), at(-.99, 4.45), .033, .019, hem, .75);
    mark(at(.49, 3.79), at(.77, 2.44), .4, .43, shadow ? INK : BARK);
    mark(at(.42, 3.96), at(.87, 2.68), .33, .28, fold);
    mark(at(.39, 3.18), at(1.02, 3.35), .058, .07, INK);
    mark(at(.47, 3.94), at(.88, 3.37), .064, .038, hem, .87, .09);
  }
  const crown = at(-.08, 4.59);
  mark(at(.16, 4.74), at(.12, 4.02), .41, .32, INK);
  mark(crown, at(-.26, 4.13), .37, .24, face);
  mark(at(-.35, 4.52), at(-.53, 4.27), .121, .046, shadow ? INK : BONE);
  mark(at(-.47, 4.41), at(-.28, 4.42), .05, .025, INK);
  if (hat) {
    mark(at(-.21, 4.27), at(-.61, 3.37), .25, .033, hem, .98, -.08);
    mark(at(-.31, 4.19), at(-.52, 3.61), .089, .028, fold);
    mark(at(-1.57, 4.39), at(1.35, 4.82), .11, .105, INK, 1, -.15);
    const tip = at(-.22, 5.39);
    mark(at(-1.54, 4.45), at(.16, 4.91), .038, .41, waist, 1, -.1);
    mark(tip, at(1.39, 4.88), .31, .027, fold, 1, -.14);
    mark(tip, at(-1.56, 4.46), .24, .027, hem, 1, .13);
    mark(at(-1.58, 4.46), at(1.45, 4.91), .052, .052, hem, 1, -.13);
    for (let k = 0; k < 6; k++) mark(tip, at(-1.24 + .46 * k, 4.45 + k * .078), .018, .043, INK, .59);
    mark(at(-1.37, 4.42), at(-.93, 4.54), .041, .012, shadow ? STEEL : LIGHT);
    mark(at(-1.23, 4.44), at(-1.11 + .07 * breeze, 4.04), .034, .009, fold);
    mark(at(.72, 4.76), at(.27, 3.97), .039, .016, INK, 1, .13);
    mark(at(.52, 3.75), at(1.06, 3.89), .081, .066, waist);
    mark(at(.65, 3.57), at(1.02, 3.66), .036, .024, hem, .78);
    mark(at(-.17, 4.27), at(-.7, 3.54), .059, .013, shadow ? STEEL : BONE, .88, -.12);
  } else {
    mark(at(-.32, 4.78), at(.17, 4.61), .32, .42, INK, 1, .17);
    mark(at(-.35, 4.69), at(.27, 4.14), .13, .12, INK, 1, -.12);
    const plait = at(.84 + wind, child ? 3.08 : 1.27 + .18 * breeze);
    mark(at(.29, 4.67), plait, .31, .037, INK, 1, .23);
    mark(at(.44, 4.38), plait, .071, .024, STEEL, .72, .18);
    if (child) {
      for (const k of [-1, 1]) {
        const knot = at(.4 * k, 5.02);
        mark(knot, at(.48 * k, 5.19), .19, .23, INK);
        mark(knot, at(.47 * k, 4.81), .11, .057, shadow ? SHALE : 0xb0583f);
        mark(at(.32 * k, 5.21), at(.54 * k, 5.17), .045, .01, hem);
      }
    } else {
      mark(at(.05, 4.97), at(.23, 5.53), .32, .19, INK, 1, -.13);
      mark(at(-.35, 5.08), at(.76, 5.32), .046, .035, hem);
      mark(at(.57, 5.29), at(.72, 5.37), .096, .068, shadow ? STEEL : BRASS);
      mark(at(.58, 5.27), at(.67 + .12 * breeze, 4.78), .033, .019, hem);
      mark(at(-.39, 3.96), at(1.23 + wind, 2.14 + .17 * breeze), .13, .064, fold, 1, -.28);
      mark(at(.39, 3.58), at(1.45 + wind, 2.52 + .14 * breeze), .074, .016, hem, .8, -.18);
      mark(at(.21, 4.77), at(.96 + wind, 1.48 + .18 * breeze), .048, .009, SHALE, .91, .24);
      mark(at(-.58, 2.45), at(-.37, 1.78), .073, .018, hem, .94, -.16);
    }
    mark(at(-.44, 4.86), at(.19, 4.99), .041, .018, SILVER, .67, .11);
  }
}

/** The empty well has three cross benches. Their ends disappear behind the near gunwale. */
function well(mark: Stroke, { on }: Boat) {
  mark(on(-7.94, 1.95), on(7.7, 1.81), .44, .45, SHALE, 1, -.84);
  mark(on(-6.83, 1.23), on(6.79, 1.16), .52, .57, OAK, 1, -.43);
  mark(on(-7.87, 2.31), on(7.81, 2.12), .11, .1, INK, 1, -.49);
  mark(on(-7.72, 2.26), on(7.72, 2.15), .073, .031, RUSH, .91, -.43);
  mark(on(-7.44, 2.09), on(7.48, 1.99), .082, .065, BARK, .88, -.56);
  for (let r = -5; r <= 5; r++) {
    const u = r * 1.19;
    const v = 1.67 + u * u * .007;
    mark(on(u, v), on(u + .33, v - .66), .067, .1, BARK);
    mark(on(u - .045, v), on(u + .13, v - .6), .048, .022, RUSH, .7);
  }
  for (const { seat } of TRAVELLERS) {
    mark(on(seat - .58, 1.66), on(seat + .62, .62), .27, .26, INK);
    mark(on(seat - .59, 1.71), on(seat + .62, .71), .19, .18, BARK);
    mark(on(seat - .7, 1.68), on(seat + .47, .78), .059, .038, RUSH);
  }
}

function planks(mark: Stroke, { on }: Boat) {
  const bow = on(-8.93, 2.96);
  const stern = on(8.71, 2.37);
  mark(on(-6.21, .66), on(6.1, .64), .73, .71, INK, 1, -.32);
  mark(on(-5.09, .4), bow, .58, .096, INK, 1, .61);
  mark(on(5.48, .48), stern, .65, .088, INK, 1, -.49);
  mark(on(-7.65, 1.6), on(7.74, 1.39), .36, .34, SHALE, 1, -1.03);
  mark(on(-7.38, 1.16), on(7.35, 1.03), .22, .28, OAK, 1, -.94);
  mark(on(-7.66, 1.91), on(7.7, 1.7), .16, .14, INK, 1, -1.01);
  mark(on(-7.48, 1.88), on(7.64, 1.64), .092, .061, BARK, 1, -.99);
  mark(on(-7.43, 1.95), on(7.61, 1.71), .061, .029, RUSH, .94, -.99);
  mark(on(-7.38, 1.43), on(7.46, 1.26), .053, .034, BARK, .85, -1.02);
  mark(on(-7.1, .96), on(7.28, .83), .049, .023, STEEL, .86, -.85);
  mark(on(-6.47, 1.27), bow, .24, .16, OAK, 1, .36);
  mark(on(-6.25, 1.48), bow, .069, .045, RUSH, .94, .25);
  mark(on(-7.93, 1.83), on(-9.1, 3.22), .132, .031, INK, 1, .18);
  mark(on(-7.26, 1.49), on(-8.83, 2.75), .059, .016, GOLD, .93, .17);
  mark(on(6.46, 1.22), stern, .28, .13, OAK, 1, -.21);
  mark(on(6.48, 1.42), stern, .068, .04, RUSH, .95, -.18);
  // Broken grain and old nail heads in the light from the bow.
  for (let k = 0; k < 23; k++) {
    const u = chance(k, 9) * 13 - 6.8;
    const v = .016 * u * u + .72 * chance(k, 3);
    const length = .12 + .69 * chance(k, 2);
    mark(on(u, v), on(u + length, v + length * .032 * u), .018 + .034 * chance(k, 8), .007, k % 3 ? RUSH : STEEL, .56);
  }
  for (const u of [-6.42, -5.91, -3.35, .05, 3.58, 5.93, 6.25]) {
    const v = .81 + u * u * .017 - .012 * u;
    mark(on(u, v), on(.95 * u, v - .77), .08, .055, INK);
    mark(on(u - .05, v + .019), on(.95 * u - .07, v - .54), .039, .015, RUSH, .84);
  }
  // A few loops of the painter and the pin they hang from.
  mark(on(5.51, 1.17), on(5.62, 2.38), .11, .08, INK);
  mark(on(5.46, 2.38), on(5.75, 2.39), .054, .054, RUSH);
  for (let k = 0; k < 3; k++) mark(on(5.57, 1.71), on(7.22, 1.76), .037, .027, RUSH, .93, -.32 - k * .12);
}

/** The crook pitches with the bow. The paper light hangs a little behind it. */
function lantern(mark: Stroke, { on, lamp: [x, y], size }: Boat, flame: number) {
  const at = (u: number, v: number): Point => [x + u * size, y + v * size];
  mark(on(-5.73, 1.86), on(-6.01, 5.84), .083, .05, INK, 1, -.14);
  mark(on(-5.83, 2.02), on(-6.05, 5.78), .034, .021, BRASS, .8, -.137);
  mark(on(-6.01, 5.82), on(-7.64, 5.59), .057, .042, OAK, 1, -.37);
  mark(on(-6.01, 5.87), on(-7.51, 5.71), .035, .019, RUSH, 1, -.31);
  mark(on(-7.53, 5.68), at(0, .65), .033, .041, INK);
  mark(on(-6.9, 1.86), on(-4.13, 1.65), .59, .14, GOLD, .44 * flame, -.17, 1);
  mark(at(0, .18), at(0, -.23), 2.13, 1.83, 0xff9a3b, .27 * flame, 0, 1);
  mark(at(0, -.54), at(0, -1.38), .089, .026, 0xc36b36, 1, -.048);
  mark(at(0, .32), at(0, -.32), .46, .39, OAK);
  mark(at(0, .36), at(0, -.36), .41, .34, 0xed8737);
  mark(at(0, .33), at(0, -.29), .29, .28, LIGHT, .91 * flame);
  for (const k of [-1, 1]) mark(at(k * .17, .51), at(k * .15, -.49), .032, .03, OAK, .87, k * .11);
  mark(at(-.51, .55), at(.5, .54), .08, .08, INK, 1, .08);
  mark(at(-.36, .61), at(.31, .64), .051, .027, BRASS, 1, .05);
  mark(at(-.36, -.51), at(.35, -.51), .084, .071, OAK, 1, -.036);
  mark(at(0, .28), at(0, -.28), .87, .91, 0xffda73, .43 * flame, 0, 1);
  mark(at(-.06, .16), at(.017, -.18), .13, .15, 0xffffe9, flame);
}

function ring(mark: Stroke, [x, y]: Point, age: number, size: number) {
  if (age <= 0 || age >= 1.6) return;
  const radius = (.27 + 1.91 * age) * size;
  const strength = smooth(age / .18) * smooth((1.6 - age) / 1.32);
  for (const side of [-1, 1]) {
    const a: Point = [x - radius, y - .12 * age];
    const b: Point = [x + radius, y + .05 * age];
    mark(a, b, .084, .023, INK, .45 * strength, side * radius * .22);
    mark([a[0], a[1] + .052], b, .044, .026, BONE, .82 * strength, side * radius * .22);
  }
}

/** Flat chips at the water's edge. A white thread of foam comes between the shoes and their ink. */
function shelf(mark: Stroke, time: number) {
  for (let i = 0; i < 17; i++) {
    const x = i * .58 - .27;
    const y = -.31 * x - .09 + .21 * chance(i, 13);
    const width = .24 + .6 * chance(i, 19);
    const light = .5 + .37 * Math.sin(i * 1.7 + time * 2.9);
    mark([x - width, y], [x + width * .82, y - .21], .11, .24, SHALE, .86, -.067);
    mark([x - width, y], [x + width * .53, y + .08], .073, .014, STEEL, .74);
    mark([x - width, y - .19], [x + .037, y - .33], .062, .018, SILVER, light, -.044);
  }
}

function looseInk(mark: Stroke, shade: Shadow, feet: Point, time: number) {
  const { x, y, age, rise, pull, step, board, size } = shade;
  const [u, v] = feet;
  ring(mark, feet, age - .14, .78);
  if (!pull) return;
  if (pull < .72) {
    const last = 1 - smooth((pull - .23) / .49);
    const tip: Point = [mix(x, u, last), mix(y, v, last)];
    mark(tip, [x, y], .043, .21, INK, last, -.31 * last);
    mark([tip[0] - .05, tip[1]], tip, .062, .024, SILVER, last);
  }
  const wet = rise * (1 - board);
  const reach = size * (1 + .24 * Math.abs(step));
  mark([x - reach, y], [x + reach, y + .04], .33, .43, INK, .89 * wet, -.12, 1);
  for (let i = 0; i < 5; i++) {
    const flick = Math.sin(time * 3.5 + i * 5);
    const end = x + (.86 + .37 * flick) * reach;
    const down = y + .2 - i * .14;
    mark([x + .16 * flick, down], [end, down + .17], .118, .017, INK, (.72 - i * .13) * wet, -.13);
  }
  ring(mark, [x, y], age - 1.23, .8);
}

/** Broken slivers of light follow the paper lantern down the current. */
function water(mark: Stroke, { boat, time }: Crossing, flame: number) {
  const { x, y, pitch, size, load, lamp, away } = boat;
  const at = (u: number, v: number): Point => [x + size * u, y + size * (u * pitch + v)];
  mark(at(-6.7, -.12), at(6.73, -.08), 1.25, .94, INK, .68, -.23, 1);
  for (let k = 0; k < 37; k++) {
    const u = 14.7 * chance(k, 2) - 7.4;
    const v = chance(k, 4) ** 2;
    const curl = Math.sin(4.1 * time + 8 * k);
    const reach = .29 + .78 * chance(k, 8) + .14 * curl;
    const h = .06 * curl - v * 1.64;
    mark(at(u - reach, h), at(u + reach, h - .08), .148, .029, v < .12 ? SILVER : INK, .45 * (1 - v), .07 * curl, .38);
  }
  const shine = (lamp[0] - x) / size;
  mark(at(shine, .31), at(shine + .14, -3.27), .76, .63, GOLD, .23 * flame, -.05, 1);
  for (let k = 0; k < 26; k++) {
    const s = chance(k, 31);
    const u = shine + .31 * Math.sin(time * 4 + 7 * k) + .63 * s;
    const v = -4.38 * s + .127 * Math.sin(k * 11 + time * 2.6);
    const half = .086 + (.62 + .27 * Math.sin(5 * time + k)) * chance(k, 13);
    mark(at(u - half, v), at(u + half, v + .06), .041 + .064 * chance(k, 6), .014, k % 3 ? GOLD : LIGHT, (.75 - .61 * s) * flame, -.055, .48);
  }
  const speed = away ? smooth(away / 2.2) : smooth((4.49 - time) / 2.6);
  for (const side of [-1, 1]) {
    const u = away ? 1 : -1;
    for (let i = 0; i < 7; i++) {
      const s = (time * .61 + i * .14) % 1;
      const v = side * (s * 1.15 + .29);
      const sweep = .68 * Math.sin(i * 3 + s * 4.2);
      mark(at(u * (3 + s * 6), v), at(u * (8 + s * 6), v * 1.36 + s * .64 + sweep), .091, .01, BONE, Math.sin(s * Math.PI) * .46 * speed, -.34 * side);
    }
  }
  ring(mark, at(-2.95, -.05), load - .15, 1.52);
  ring(mark, at(3.97, -.06), load - .27, 1.22);
}

const [east, north] = LANDING;
const BAY: Extent = [east - 45, north - 24, east + 11, north + 11];

export function createFerry(device: Pick<Device, 'mesh' | 'ready'>, quad: Mesh, textures: DrawCall<'ferry'>['textures']) {
  const watch = watchPath(LANDING, BAY, .14, () => device.ready('ferry', 'riverMist'));
  let brush: Brush | undefined;
  let seen: Boat | undefined;
  let glow = 0;
  let called = -Infinity;
  const tap = (clock: number) => { called = clock; };
  return {
    /** An occupied boat still takes the tap. The reflected lantern does not. */
    under([x, y]: Point, room: number) {
      if (!seen) return undefined;
      const { on, lamp, size } = seen;
      const p: Point = [x - east, y - north];
      const rim = [on(-9, 3.16), on(-5.91, 1.98), on(5.68, 2.04), on(8.8, 2.55), on(6.24, .09), on(-6.28, .09)];
      if (depthIn(rim, p) < -room && Math.hypot(p[0] - lamp[0], p[1] - lamp[1]) > .85 * size + room) return undefined;
      return seen.moored ? { tap } : {};
    },
    paint(draw: Draw, frame: Frame) {
      seen = undefined;
      const visit = watch(frame);
      if (!visit) return;
      const { time } = visit;
      const { look, clock, pointed, seconds } = frame;
      const crossing = ferryAt(time, clock - called);
      const { boat, shadows } = crossing;
      const { size, x, y, mist, pitch, away } = boat;
      const ink = brush ??= createBrush(device, 384);
      const origin = look.on(LANDING);
      const amount = visit.amount * smooth(time / .48);
      const show = (fog = 0, reflected = 0, waterline = [0, -100, 0]) => {
        draw({ pipeline: 'ferry', ...ink.take(), textures, numbers: { origin, amount, mist: fog, reflected, waterline } });
      };
      glow = mix(glow, Number(boat.moored && pointed === 'ferry'), 1 - Math.exp(-seconds * 7));
      const call = smooth(1 - Math.abs(crossing.since - .22) / .26);
      const flame = .91 + .13 * Math.sin(time * 4.4) + .09 * Math.sin(time * 7.8) + glow * .64 + call * .92;
      if (mist < 1) {
        if (amount > .5 && mist < .68) seen = boat;
        water(ink.scaled(size), crossing, flame);
        show(mist);
        well(ink.scaled(size), boat);
        lantern(ink.scaled(size), boat, flame);
        shadows.forEach((shade, i) => {
          if (shade.board >= .5) traveller(ink, i, time, shade);
        });
        planks(ink.scaled(size), boat);
        show(mist, 0, [x, y, pitch]);
      }
      shadows.forEach((shade, i) => {
        if (shade.board >= .5) return;
        looseInk(ink.scaled(1), shade, TRAVELLERS[i].feet, time);
        traveller(ink, i, time, shade);
        show(0, 1 - shade.rise);
      });
      shelf(ink.scaled(1), time);
      for (const [i, { feet: [u, v] }] of TRAVELLERS.entries()) {
        const mark = ink.scaled(1);
        mark([u - .69, v], [u + 1.13, v + .08], .16, .23, INK, .76, -.031, 1);
        traveller(ink, i, time);
      }
      show();
      const fog = away ? .79 * smooth(away / 4.1) * smooth((10.4 - away) / 3.71) : .62 * smooth((3.8 - time) / 3.6);
      if (fog > 0) {
        const [cx, cy] = look.on([east - (away ? 28 : 25), north + (away ? -13.4 : 5.7)]);
        const [w, h] = [23 * look.scale, 12 * look.scale];
        draw({ pipeline: 'riverMist', mesh: quad, textures, numbers: { area: [cx - w, cy - h, 2 * w, 2 * h], amount: amount * fog } });
      }
    },
  } satisfies Encounter;
}
