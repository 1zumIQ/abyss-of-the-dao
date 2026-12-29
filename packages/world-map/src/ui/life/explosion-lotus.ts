import type { Point } from '@daoyuan/world-map/atlas';
import { along, chance, clamp, mix, smooth, TURN, type Keys } from '../math';
import { ACTS, EXPLODES as T } from './explosion';

/** Where the flower opens, from her feet, on the picture. There she would miss it by a head, and so it comes to meet her while she falls. */
const [OPENS, MEETS]: Point[] = [[-3.0, .08], [-2.12, .02]];
/** When it begins to open. The camera is far away by then, and she looks the other way. When she is on her feet again it closes. */
const [BLOOMS, CLOSES] = [T.returns - 1.5, ACTS.rises + 1.3];
/** When she comes down on it. */
export const CATCHES = ACTS.topples + .65;
/** When it has closed and leaves. */
const LEAVES = CLOSES + 1.05;
/** It sets out, and is under her. */
const [HOPS, LANDS] = [ACTS.topples + .17, ACTS.topples + .55];
/** When the sword comes down on them. */
export const STRUCK = ACTS.sword + .74;

/** The whorls from the outermost in: how many petals, how long and how wide each is, how far it is raised at its foot and at its tip when it is open, and how deep it is as a bowl. */
const WHORLS = [
  { count: 9, long: 2.25, wide: .84, foot: .02, tip: .62, bowl: .55, from: .24, turned: 0 },
  { count: 9, long: 1.98, wide: .78, foot: .30, tip: 1.12, bowl: .75, from: .23, turned: .5 },
  { count: 7, long: 1.58, wide: .65, foot: .62, tip: 1.38, bowl: .95, from: .21, turned: .75 },
] as const;

/** Numbers of a petal, in the order of `petal` in `pipelines.ts`. */
export const PETAL = 12;

/** How far it gives as she falls into it, from its rest at 0 all the way down at 1: down, up again and out of breath. The sword comes down on it as well, which is less. */
const GIVES: Keys = [
  [CATCHES, 0], [CATCHES + .12, 1], [CATCHES + .36, -.46], [CATCHES + .62, .24], [CATCHES + .86, -.10], [CATCHES + 1.1, 0], [STRUCK, 0], [STRUCK + .09, .60], [STRUCK + .32, -.24], [STRUCK + .54, .10], [STRUCK + .75, 0],
];
export const givesAt = (since: number) => (since <= CATCHES ? 0 : along(GIVES, since));

/**
 * The flower at a moment: where it is, how large and how far open, and its petals, those behind the heart of it first. `front` is where those begin that stand before somebody who lies in it, and `bears` how much of her weight is on it.
 */
export function lotusAt(since: number) {
  if (since < BLOOMS || since > T.sleeps - .3) return undefined;
  const shuts = smooth((since - CLOSES) / 1.5);
  // Closed, it lifts off and flies home over the trees, ever faster, and by the time it is gone nobody sees it any more.
  const flies = Math.max(0, since - LEAVES) / (T.sleeps - .3 - LEAVES);
  const grown = smooth((since - BLOOMS) / .9) * (1 - .46 * smooth((since - CLOSES - .5) / 1.2)) * (1 - smooth((flies - .84) / .16));
  const opens = (1 - Math.exp(-3.1 * Math.max(0, since - BLOOMS - .35)) * Math.cos(3.4 * Math.max(0, since - BLOOMS - .35))) * (1 - shuts);
  const gives = givesAt(since);
  // It ducks, hops over and lands.
  const hop = clamp((since - HOPS) / (LANDS - HOPS));
  const [gone, off] = [smooth(clamp(hop * 1.25 - .25)), Math.sin(Math.PI * clamp(hop * 1.25 - .25))];
  const ducks = Math.sin(Math.PI * clamp(hop / .3)) + .8 * smooth((since - LANDS + .05) / .05) * (1 - smooth((since - LANDS) / .1));
  const petals = WHORLS.flatMap(({ count, long, wide, foot, tip, bowl, from, turned }, whorl) => Array.from({ length: count }, (_, index) => {
    const luck = (which: number) => chance(whorl, index, which, 83);
    // Each gives by itself, some sooner and some more, and most of all those on which she lies.
    const gives = givesAt(since - .055 * luck(9)) * mix(.65, 1.35, luck(10));
    const around = (index + turned + .22 * (luck(1) - .5)) / count * TURN;
    // The outer ones open first, and each breathes a little by itself.
    const open = Math.min(1.08, Math.max(0, opens * 1.25 - (.12 * whorl + .06 * luck(2)) * (1 - opens)));
    const breath = .022 * Math.sin(since * 1.7 + 6 * luck(3)) * open;
    const near = -Math.sin(around);
    // One looks into it: those of the inner ones that stand before its heart lie lower.
    const bows = 1 - [.10, .22, .52][whorl] * smooth(near / .8);
    // Pressed down in its middle it closes around her, and it opens wide as it throws her up. While it hops, the petals lag behind.
    const low = mix(1.16, (foot + .10 * (luck(4) - .5)) * bows, open) - (.10 + .12 * Math.max(0, Math.cos(around))) * gives - .06 * ducks;
    const high = mix(2.30, (tip + .22 * (luck(5) - .5)) * bows, open) + (.36 - .06 * whorl) * gives + .26 * off * Math.cos(around) - .14 * ducks + breath;
    return { around, near, whorl, row: [around, long * mix(.9, 1.08, luck(6)), wide * mix(.92, 1.08, luck(7)) * mix(.86, 1, Math.min(1, open)), from * mix(.75, 1, open), low, high, bowl * mix(1.7, 1, Math.min(1, open)), luck(8), .16 * whorl, whorl / 2, 1, 0] };
  }));
  // The far ones first. Of those behind the heart the inner ones stand before the outer ones, and of those in front the outer ones do.
  const order = ({ near, whorl }: typeof petals[number]) => (near < 0 ? -10 + near * 4 + whorl * 3 : near * 4 - whorl * 3);
  petals.sort((a, b) => order(a) - order(b));
  // She lies on those to her left and right. Only the nearest stand before her.
  const [under, before] = [petals.filter(({ near }) => near <= .66), petals.filter(({ near }) => near > .66)];
  return {
    at: [mix(OPENS[0], MEETS[0], gone) - 6.6 * flies ** 1.9, mix(OPENS[1], MEETS[1], gone) + .26 * off + 1.5 * flies + 8.2 * flies ** 2.4] satisfies Point,
    petals: Float32Array.from([...under, ...before].flatMap(({ row }) => row)), front: under.length, grown, open: opens, squash: 1 - .16 * gives - .12 * ducks + .06 * off,
    bears: smooth((since - CATCHES + .1) / .1) * (1 - smooth((since - ACTS.rises - .6) / .6)),
  };
}
/** Specks of its light: some fly up as she falls into it, and some stay behind as it leaves. Where from and how far around they rise, how long ago the first of them left, until when more come and how long each lives. All are gone when the scene ends. */
export function specksAt(since: number): Readonly<{ at: Point; wide: number; age: number; until: number; lives: number }> | undefined {
  const heart: Point = [MEETS[0], MEETS[1] + .35];
  if (since > CATCHES && since < CATCHES + 3.4) return { at: heart, wide: 1.5, age: since - CATCHES, until: .7, lives: 2.2 };
  return since > LEAVES ? { at: heart, wide: .9, age: since - LEAVES, until: .55, lives: 1.1 } : undefined;
}
