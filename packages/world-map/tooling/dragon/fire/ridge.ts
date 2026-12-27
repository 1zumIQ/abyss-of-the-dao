import { MOST_BEDS, type Bed, type Fire } from './fire';

// Fire along an edge of bone, in a world that comes round again after 256 亿里: beds of uneven strength that run into
// each other, some higher and some lower. No wind reaches it, so that it can burn along an edge of any direction.
const [WIDTH, BEDS] = [256, 13];
/** Always the same number from 0 to 1 for a bed and what it is for. */
const some = (bed: number, what: number) => {
  const s = Math.sin(bed * 127.1 + what * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const beds = Array.from({ length: BEDS }, (_, bed): Bed => ({
  at: [(bed + .5 + (some(bed, 1) - .5) * .7) * WIDTH / BEDS, 10 + (some(bed, 2) - .5) * 5, 20 + (some(bed, 3) - .5) * 12],
  turn: (some(bed, 4) - .5) * .3, half: [9 + 9 * some(bed, 5), 2.6 + 1.2 * some(bed, 6), 5], grain: 3,
  throws: [-6, 30, 0], hold: 9, fuel: .72 + .28 * some(bed, 7), heat: .8 + .2 * some(bed, 7), uneven: 1.5, changes: .8,
}));
/** A bed near one end reaches over into the other. */
const comesRound = (bed: Bed): readonly Bed[] => {
  const [x, y, z] = bed.at;
  const other = x < 20 ? x + WIDTH : x > WIDTH - 20 ? x - WIDTH : undefined;
  return other === undefined ? [bed] : [bed, { ...bed, at: [other, y, z] }];
};

export default {
  size: [WIDTH, 96, 40], round: true, view: [0, 0, WIDTH, 80], picture: [1024, 320], layers: [[0, 40]],
  frames: 84, seed: 5, rounds: 12,
  wind: { speed: [0, 0, 0], hold: 1.2 }, lull: 1000,
  lift: 1000, cools: 1.1, coolsHot: 1.6, burns: .6, stir: { strength: 1100, wide: 10, rises: 20, inWind: 1 }, threads: 1, smooths: .1,
  sheet: .27, sheetWide: .09, core: .05, dark: .10, fades: .42, glow: .9, cover: .5,
  beds: beds.flatMap(comesRound).slice(0, MOST_BEDS),
} satisfies Fire;
