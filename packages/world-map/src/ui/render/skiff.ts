import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { PASS, skiffAt } from '../life/skiff';
import { arch, chance, mix, smooth } from '../math';
import { createBrush, type Stroke } from './brush';
import type { Drawing } from './encounter';
import type { Palette } from './painter';
import type { Draw } from './recorder';
import { watchPath, type WalkFrame } from './walkers';

type Crossing = ReturnType<typeof skiffAt>;
const [INK, TAR, WOOD, CANE, STRAW, LIGHT] = [0x22252b, 0x3e302b, 0x754e3b, 0xb18554, 0xe2b578, 0xffe1a3];
const [BLUE, CLOTH, HEM, RED] = [0x273341, 0x475863, 0xb9a482, 0x9d3523];

/** Split bamboo under a patched reed mat. The last hoop opens towards the boatman. */
function shelter(mark: Stroke, pose: Crossing) {
  const on = (u: number, v: number) => pose.on(.88 * u - 2.4, v);
  mark(on(-14.5, 5.4), on(.5, 5.6), 2.7, 2.3, INK);
  mark(on(-12.8, 8.2), on(-1.8, 8.1), 3.9, 4.8, TAR, 1, .55);
  mark(on(-11.6, 10.9), on(-.7, 10.7), 2.3, 2.6, CANE, 1, .37);
  mark(on(-14, 8.3), on(-3.3, 8.8), 2.7, 3.3, WOOD);
  mark(on(-11.9, 12.7), on(-.8, 12.7), .74, .44, STRAW, 1, .37);
  mark(on(-13.9, 10.9), on(-4.6, 10.8), .88, .65, CANE, 1, .46);
  mark(on(-14.8, 7.4), on(-4.2, 7.6), .8, .9, 0x694031);
  // A bleached patch at the crown and ragged ends that the ropes do not quite catch.
  mark(on(-10.3, 11.4), on(-7, 11.9), .78, .89, STRAW, .66, .13);
  mark(on(-13.7, 9.1), on(-7.2, 9.5), .17, .53, INK, .61, .21);
  for (let i = 0; i < 16; i++) {
    const x = -14.8 + chance(i) * 11.3;
    mark(on(x, 9.2), on(x - .18, 5.3 + 2 * chance(i, 9)), .19, .09, i % 3 ? CANE : INK, .81, -.24);
  }
  for (const x of [-15, -10.8, -6.2]) {
    mark(on(x, 5), on(x + 3.9, 13), .46, .32, TAR, 1, 1.67);
    mark(on(x - .26, 7.1), on(x + 3.7, 13.2), .21, .39, STRAW, 1, 1.29);
    mark(on(x + 1.8, 12.8), on(x + 3.7, 13.3), .27, .08, LIGHT, 1, .24);
  }
  mark(on(-3.3, 4.7), on(-.55, 12.3), .52, .43, STRAW, 1, 1.43);
  mark(on(-1, 5.2), on(.1, 10.5), 2.67, 1.75, INK);
  mark(on(-.48, 12.5), on(2.65, 5), .58, .25, TAR, 1, 1.17);
  mark(on(-.46, 12.6), on(2.27, 8.8), .25, .15, CANE, 1, .62);
  mark(on(-14.8, 6.5), on(-3.7, 6.6), .32, .18, CANE, .81, -.25);
}

/** The raised stem, the far rail and floorboards, then the planks on this side of his feet. */
function boat(mark: Stroke, pose: Crossing) {
  const { on, hip, drive } = pose;
  mark(on(-21, 6.1), on(20.8, 6.5), 2.17, 2.05, TAR, 1, -2.22);
  mark(on(-22.8, 8.7), on(21.7, 8.6), .64, .52, WOOD, 1, -2.4);
  mark(on(-21.8, 8.9), on(21.8, 8.9), .28, .17, STRAW, .93, -2.44);
  for (const x of [3, 8, 13, 18]) mark(on(x, 6.5 + x * .056), on(x - 2, 3.9), .26, .08, CANE);
  shelter(mark, pose);
  mark(on(9.8, hip), on(13.6, 4.35), 1.31, .77, BLUE);
  mark(on(8.4, hip), on(5.1 - drive, 7.6), 1.6, 1.08, CLOTH);
  mark(on(5.1 - drive, 7.6), on(5.5, 3.6), 1.09, .67, INK);
  mark(on(4.2 - drive, 7.5), on(5, 5.2), .31, .13, HEM);
  mark(on(-20.1, 4.2), on(19.7, 4.17), 2.29, 2.29, INK, 1, -2.9);
  mark(on(-16.5, 1.5), on(16.9, 1.2), 1.55, 1.47, TAR, 1, -1.73);
  mark(on(-24.5, 10.2), on(-18.3, 2.1), .92, 1.68, TAR, 1, -1.03);
  mark(on(16.1, 1.6), on(22.5, 9), 1.35, .46, TAR, 1, -1.47);
  mark(on(-22.1, 6.2), on(21.2, 6.7), 1.28, 1.13, WOOD, 1, -4.55);
  mark(on(-20.4, 4.55), on(19, 4.5), .29, .53, TAR, 1, -3.59);
  mark(on(-19, 3.6), on(11, 1.8), .31, .12, CANE, .83, -2.24);
  for (let i = 0; i < 11; i++) {
    const u = -18 + i * 3.2;
    const v = 1.4 + .01 * u * u + .81 * chance(i);
    mark(on(u, v), on(u + 3.67, v + u * .07), .34, .07, i % 3 === 1 ? STRAW : TAR, .77);
  }
  mark(on(-23.2, 8.1), on(22, 7.7), .66, .59, INK, 1, -4.41);
  mark(on(-23.1, 8.43), on(21.8, 8.16), .44, .26, CANE, 1, -4.39);
  mark(on(-24.6, 10.6), on(-21, 4.2), .32, .17, LIGHT, 1, -.71);
  mark(on(-22.9, 8.71), on(-9.4, 4.85), .34, .08, LIGHT, 1, -.51);
  mark(on(1.6, 4.24), on(16.7, 6.7), .21, .32, STRAW, 1, -.48);
  // Coils over the rail, a lashing on the bow and a broken thole at the stern.
  for (const x of [-12.8, -11.9, 1.3, 2]) {
    mark(on(x, x < 0 ? 5.5 : 4.1), on(x - .61, 1.1), .33, .16, x < 0 ? STRAW : CANE, .89, -.27);
  }
  mark(on(-21.4, 6.5), on(-20.2, 9.9), .55, .42, TAR);
  mark(on(-22.2, 8.4), on(-19.4, 7.5), .45, .31, STRAW);
  mark(on(-20.6, 7.4), on(-14.9, 5.6), .22, .14, STRAW, .93, -1.9);
  mark(on(18, 7.2), on(18.2, 10.4), .51, .37, TAR);
  mark(on(17.6, 10.6), on(18.4, 10.6), .19, .17, STRAW);
}

function boatman(mark: Stroke, { on, shoulder: [x, y], hip, drive, time, stow, oar }: Crossing) {
  const body = (u: number, v: number): Point => [x + u, y + v];
  const hem = on(14.8 + drive, hip - 2.7);
  mark(body(-.7, -.4), oar.high, 1.29, .51, BLUE, 1, -.83);
  mark(body(-1.14, .32), oar.high, .42, .12, HEM, .98, -.64);
  mark(body(0, .2), hem, 1.92, .53, BLUE, 1, -.95);
  mark(body(.25, .1), on(9, hip - .4), 1.89, 2.33, CLOTH, 1, .41);
  mark(body(.74, .22), on(13.8, hip - 1.3 + .54 * Math.sin(5 * time)), 1.17, .14, BLUE, 1, -.55);
  mark(body(1, -.16), hem, .8, .13, HEM, .84, -.67);
  mark(body(.15, .38), on(12.4, hip + .11), .63, .27, HEM, .63, -.54);
  mark(body(-.71, -.4), on(7.7, hip), .56, .07, INK, .94, .44);
  mark(on(7.55, hip), on(11.05, hip - .67), .45, .29, TAR);
  mark(body(-.49, 2), body(-.72, .7), 1.27, .85, TAR);
  mark(body(-1.77, 1.87), body(-1.39, .91), .71, .43, CANE);
  mark(body(-1.8, 1.12), body(-1.25, -.65), .42, .07, TAR, 1, -.18);
  // Both ends of the scarf stream east. Its knot follows the neck, even while he stoops.
  const wind = 1.1 * Math.sin(time * 5.7) + .46 * Math.sin(time * 11);
  const tail = body(8.6, 1.4 + .54 * wind);
  mark(body(-1, .52), body(1.7, .94), .63, .52, RED);
  mark(body(1.2, .89), tail, .77, .41, RED, 1, -.64 + .29 * wind);
  mark(tail, body(14.2, 1.28 - wind), .44, .05, RED, 1, .51);
  mark(body(1.7, 1.33), body(7, .97 + .56 * wind), .28, .05, 0xed8b4d, .88, -.48);
  mark(body(3, .49), body(10.7, -.37 + .3 * wind), .28, .03, RED, .86, .35);
  const brim = (u: number, v: number) => body(u - .79, v + 2.64 + u * (.14 + .05 * drive + .11 * stow));
  mark(brim(-3.7, 0), brim(3.55, 0), .48, .61, INK, 1, -.54);
  mark(brim(-2.7, .37), brim(2.23, .4), .55, .77, WOOD);
  mark(brim(-.12, 1.97), brim(-3.69, .12), .62, .19, STRAW, 1, .28);
  mark(brim(.08, 1.92), brim(3.39, .1), .72, .22, CANE, 1, -.25);
  mark(brim(-.44, 1.82), brim(-.89, .24), .47, .89, STRAW);
  for (const u of [-2.8, -1.5, .5, 1.9]) mark(brim(u * .13, 2.08), brim(u, .11), .14, .23, u > 0 ? WOOD : LIGHT, .86);
  mark(brim(-.35, 2.34), brim(-2.99, .6), .27, .13, LIGHT, 1, .18);
  mark(brim(-3.65, .15), brim(2.68, .08), .21, .1, STRAW, 1, -.32);
}

function paddle(mark: Stroke, { shoulder, oar: { at, high, low } }: Crossing) {
  mark(at(1), at(26.5), .57, .43, INK);
  mark(at(2.4, -.24), at(26.5, -.24), .27, .15, STRAW);
  mark(at(.16), at(5.6), 1.19, .61, TAR);
  mark(at(.23, -.58), at(5.38, -.38), .45, .17, CANE);
  mark(at(.2, -.85), at(3.9, -.64), .23, .07, STRAW);
  mark(at(5.1), at(5.77), .45, .47, STRAW);
  mark(at(26.4, -.5), at(26.4, .45), .29, .24, WOOD);
  mark(shoulder, low, 1.53, .82, BLUE, 1, 1.05);
  mark([shoulder[0] - .7, shoulder[1] + .43], low, .66, .28, HEM, .89, .77);
  mark(low, [low[0] - .48, low[1] - .37], .53, .37, CANE);
  mark(high, [high[0] - .35, high[1] + .46], .51, .41, STRAW);
}

/** Paired cuts follow the bend the stern has already passed. They close from the old end, stopping a hair apart. */
function tracks(mark: Stroke, { x, sand, wake, sink, close }: Crossing) {
  const shade = 1 - smooth(sink * 1.86);
  mark(sand(-20, .3), sand(27, -2), 2.41, 2.74, TAR, .46 * shade, -1.66, 1);
  mark(sand(-16, -.1), sand(18, -.3), 2.38, 2.54, INK, .83 * shade, -.64, 1);
  mark(sand(-4, 1), sand(33, -4), 4.59, .04, INK, .26 * shade, -1.34, 1);
  const left = -21 + 5 * close;
  const length = 92 - 25 * close;
  for (const side of [-1, 1]) {
    let from = sand(left, 0);
    for (let i = 1; i <= 16; i++) {
      const t = i / 16;
      const u = left + t * length;
      const behind = smooth((u - 6) / 52);
      const gap = mix(3.36 - 2.21 * behind, 1.22 - .66 * behind, close);
      const arc = Math.sin(Math.PI * t);
      const to: Point = [x + u, wake(u) + side * gap * Math.sqrt(arc) + .23 * Math.sin(.27 * (x + u) + side)];
      const strength = (.89 - .37 * close) * smooth(arc * 3.1) * (1 - .79 * behind);
      const deep = .78 - .3 * close - .28 * behind;
      const bend = .11 * Math.sin(side * i * 2.9);
      mark(from, to, deep * 2.8, deep * 2.2, WOOD, .54 * strength, bend, 1);
      mark(from, to, deep, deep * .74, TAR, .89 * strength, bend, .37);
      mark([from[0], from[1] + deep], [to[0], to[1] + deep], deep * .82, deep * .63, LIGHT, strength, bend, .48);
      from = to;
    }
  }
}

/** A narrow, breaking bow wave. A separate pinch of sand lifts where the blade digs in. */
function spray(mark: Stroke, { time, sand, oar, speed, drive, sink }: Crossing) {
  const up = 1 - smooth(sink * 1.11);
  const rush = (.72 + .28 * drive) * speed;
  const height = rush * 1.43 + .4;
  mark(sand(-22, height), sand(20, -.36), 1.6, 1.31, 0xdba76f, .74 * up, -.86, 1);
  mark(sand(-24, height + .43), sand(-3, -.4), .12, 1.41, LIGHT, .87 * rush, -.56, 1);
  mark(sand(-21, height - .65), sand(14, -.57), 1.24, .48, 0xd69859, .57 * up, -.99, 1);
  mark(sand(-21.3, height + .22), sand(2, -.46), .56, .25, 0xffefc9, .88 * up, -.54, .37);
  mark(sand(-24.2, .2), sand(-9, -2.1), .04, .41, WOOD, .7 * rush, -.63, .34);
  const { east: a, surface: b } = oar;
  mark([a - 2, b], [a + 4, b - .37], .63, .26, TAR, oar.bite, -.44);
  mark([a - 1, b + .61], [a + 3, b + .19], .79, .23, LIGHT, oar.bite, -.49);
  for (let i = 0; i < 54; i++) {
    const blade = i < 15;
    const t = (time * (1.22 + chance(i, 1)) + chance(i)) % 1;
    const u = -24 + 11 * chance(i, 2) + 17 * t;
    const v = arch(t) * chance(i, 3) * (blade ? 4.61 : 3.9 * rush);
    const [px, py] = blade ? [a + t * (9 * chance(i, 4) - 3), b + v] : sand(u, v - .6 - u * .075);
    const amount = Math.sin(Math.PI * t) * (blade ? oar.bite : rush);
    if (i % 3 === 1) mark([px, py], [px + 7, py - 1], 1.24, .21, STRAW, amount * .41, -.2, 1);
    mark([px, py], [px + .43 + t * 2.21, py - .17], .38, .13, i % 4 ? LIGHT : CANE, amount);
  }
}

export function createSkiff({ device, surroundings: textures, discover }: Palette) {
  const [east, north] = PASS;
  const valley: Extent = [east - 129, north - 15, east + 120, north + 38];
  const watch = watchPath(PASS, valley, .18, () => device.ready('skiff'), { width: 37 });
  let brush: ReturnType<typeof createBrush> | undefined;
  let last: Crossing | undefined;
  let noticed: number | undefined;
  return {
    /** Only the part of the crossing clear of both ridges answers. A hand left there cannot restart the descent. */
    approach([u, v]: Point) {
      if (!last || last.x < -82 || last.x > 71 || last.sink > .78) return false;
      const dx = u - east - last.x;
      const dy = v - north - last.y - dx * last.slope;
      if (Math.hypot(dx / 33, (dy - 8) / 19) > 1) return false;
      noticed ??= last.time;
      return true;
    },
    paint(draw: Draw, frame: WalkFrame) {
      const seen = watch(frame);
      if (!seen) {
        last = undefined;
        noticed = undefined;
        return;
      }
      const pose = skiffAt(seen.time, noticed);
      const { x, y, slope, sink, stow, close } = pose;
      last = seen.amount > .5 ? pose : undefined;
      const ink = brush ??= createBrush(device, 160);
      const origin = frame.look.on(PASS);
      const lay = (cut: number, height = y) => draw({
        pipeline: 'skiff', ...ink.take(), textures, numbers: { origin, amount: seen.amount, keel: [x, height, slope], cut },
      });
      const mark = ink.scaled(1);
      tracks(mark, pose);
      lay(0);
      if (sink === 1) {
        if (close === 1) discover();
        return;
      }
      boat(mark, pose);
      boatman(mark, pose);
      lay(1);
      paddle(mark, pose);
      lay(1, mix(pose.oar.surface - (pose.oar.east - x) * slope, y, stow));
      spray(mark, pose);
      lay(0);
    },
  } satisfies Drawing;
}
