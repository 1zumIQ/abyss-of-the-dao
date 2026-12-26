import type { Bed, Fire, Triple } from './fire';

// The fire of the skull. The middle of its eye is at (140, 44). It burns in the bowl of the near eye, along the outer
// ridge of the brow and, farther back and out of the wind, behind the far one. The wind lays it back to the left.
const inBowl = (x: number, y: number, turn: number): Bed => ({
  at: [x, y, 38], turn, half: [9, 4.5, 11], grain: 3, throws: [0, 22, 7], hold: 8, fuel: 1, heat: 1, uneven: 2, changes: .5,
});
const onBrow = (x: number, y: number, strength = 1): Bed => ({
  at: [x, y, 46], turn: -.72, half: [9, 3.5, 6], grain: 3.4, throws: [-36, 36, 5], hold: 9,
  fuel: .95 * strength, heat: strength, uneven: 1.5, changes: .9,
});
const behind = (x: number, y: number, strength = 1, half: Triple = [5, 5, 5]): Bed => ({
  at: [x, y, 11], turn: -1.05, half, grain: 3.6, throws: [-4, 40, 0], hold: 9, fuel: strength, heat: strength, uneven: 1.3, changes: .9,
});

export default {
  size: [256, 192, 72], round: false, view: [52, 12, 252, 162], picture: [800, 600], layers: [[22, 72], [0, 22]],
  frames: 100, seed: 3, rounds: 14,
  wind: { speed: [-64, 0, 0], hold: 1.3 }, lee: [104, 82, 194, 44], lull: 24,
  lift: 760, cools: .9, coolsHot: 1.3, burns: .6, stir: { strength: 2400, wide: 7, rises: 20, inWind: .3 }, threads: 1.1, smooths: .1,
  sheet: .35, sheetWide: .07, core: .06, dark: .12, fades: .46, glow: .85, cover: .5,
  beds: [
    inBowl(120, 44, -.95), inBowl(130, 34, -.7), inBowl(142, 27, -.45), inBowl(154, 26, .1), inBowl(162, 32, .7),
    onBrow(190, 53), onBrow(181, 62), onBrow(170, 71), onBrow(158, 79, .95), onBrow(146, 85, .85),
    behind(222, 54), behind(216, 68, .95), behind(208, 78, .85), behind(198, 86, .7, [6, 4, 4]),
  ],
} satisfies Fire;
