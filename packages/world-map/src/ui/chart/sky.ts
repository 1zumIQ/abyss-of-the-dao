import type { EncounterId } from '../art/encounters';

/** The side of a star on which its name stands. */
type Side = 'l' | 'r' | 't' | 'b';
/** East and south from the middle of the chart, which reaches 500 to every side, and the name's optional offset along the chosen side, all in chart units. */
type Star = readonly [id: EncounterId, east: number, south: number, side: Side, magnitude: number, aside?: number];
type Figure = Readonly<{ stars: readonly Star[]; links: readonly (readonly [number, number])[] }>;
/** A part of the sky: that over one of the five mortal lands, or over all that lies beyond them. */
type Quarter = 'beiming' | 'zhongzhou' | 'qingmu' | 'ximo' | 'nanli' | 'beyond';

/**
 * The chart, quarter by quarter: where its name stands, and its constellations. Every star is an encounter. Places and brightness are those of the real
 * stars (J2000), projected stereographically round the middle of each constellation, which is only turned, scaled and set down as a whole.
 */
export const SKY: readonly Readonly<{ quarter: Quarter; at: readonly [east: number, south: number]; figures: readonly Figure[] }>[] = [
  { quarter: 'beiming', at: [95, -405], figures: [
    // Big Dipper
    { stars: [
      ['kun', -316, -320, 'b', 1.9],
      ['army', -212, -357, 't', 2.2],
      ['sunset', -144, -334, 'b', 1.8],
      ['footprints', -58, -313, 't', 3.3],
      ['rabbit', -28, -245, 'b', 2.4],
      ['hundred', 101, -264, 'b', 2.4],
      ['link', 106, -353, 'r', 1.8],
    ], links: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]] },
  ] },
  { quarter: 'zhongzhou', at: [-176, -165], figures: [
    // Cassiopeia
    { stars: [
      ['veins', -111, -221, 't', 3.4],
      ['wedding', -61, -151, 'b', 2.7],
      ['explosion', 3, -157, 'r', 2.4, -8],
      ['peak', 44, -84, 'r', 2.2],
      ['bargain', 112, -139, 'r', 2.3, 7],
    ], links: [[0, 1], [1, 2], [2, 3], [3, 4]] },
    // Cygnus
    { stars: [
      ['tenth', -241, 156, 't', 1.3],
      ['falls', -203, 222, 'l', 2.2],
      ['practice', -118, 162, 't', 2.9],
      ['moons', -269, 295, 'r', 2.5],
      ['alchemy', -68, 374, 'r', 3.1],
    ], links: [[0, 1], [1, 4], [2, 1], [1, 3]] },
    // Lyra
    { stars: [
      ['cranes', 12, 79, 'r', 0],
      ['fishing', 8, 126, 'r', 4.3],
      ['gourd', -11, 171, 'l', 4.3, 13],
      ['peaches', 46, 257, 'r', 3.2],
      ['isle', 65, 214, 'r', 3.5],
    ], links: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 1]] },
  ] },
  { quarter: 'qingmu', at: [366, -184], figures: [
    // Scorpius
    { stars: [
      ['deer', 296, -138, 'r', 2.6, -13],
      ['market', 319, -112, 'r', 2.3, 6],
      ['web', 335, -76, 'b', 2.9],
      ['ginseng', 264, -47, 'l', 1, 15],
      ['fox', 252, 54, 'r', 2.3],
      ['tails', 265, 93, 'r', 3],
      ['ape', 280, 140, 'r', 3.6],
      ['shed', 206, 188, 'r', 1.9, 14],
      ['bottle', 173, 156, 'l', 2.4, 8],
      ['chest', 179, 127, 't', 1.6],
    ], links: [[0, 1], [1, 2], [1, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9]] },
  ] },
  { quarter: 'ximo', at: [-280, -252], figures: [
    // Orion
    { stars: [
      ['city', -238, -222, 'r', 0.5],
      ['skiff', -144, -103, 'l', 1.6],
      ['monk', -315, -37, 'l', 1.8],
      ['duel', -288, -31, 'b', 1.7, -22],
      ['woodcutter', -261, -30, 'r', 2.2],
      ['caravan', -447, 52, 'r', 2.1],
      ['dunes', -307, 145, 'b', 0.1, -36],
    ], links: [[0, 1], [0, 2], [1, 4], [2, 3], [3, 4], [2, 5], [4, 6], [5, 6]] },
  ] },
  { quarter: 'nanli', at: [23, 323], figures: [
    // Aries
    { stars: [
      ['dragon', -20, 293, 't', 2, -43],
      ['ferry', 146, 304, 'r', 2.6],
      ['ghosts', 195, 347, 'b', 3.9],
    ], links: [[0, 1], [1, 2]] },
  ] },
  { quarter: 'beyond', at: [230, -319], figures: [
    // Triangulum
    { stars: [
      ['feather', 338, -244, 'b', 3.4],
      ['suns', 206, -258, 't', 3],
      ['desk', 202, -217, 'b', 4, -26],
    ], links: [[0, 1], [1, 2], [2, 0]] },
  ] },
];
export const starsOf = ({ figures }: Pick<typeof SKY[number], 'figures'>) => figures.flatMap(({ stars }) => stars);

/** A bright star is a large one, in rem across. */
export const sizeOf = (magnitude: number) => 0.8125 - 0.105 * magnitude;

const HOMES = new Map(SKY.flatMap(({ quarter, figures }) => figures.flatMap((figure) => figure.stars.map(([id]) => [id, { quarter, figure }] as const))));
/** The constellation of an encounter. Every one has its star. */
const homeOf = (id: EncounterId) => HOMES.get(id)!;

/** Where an encounter lies, as far as it tells before it is found. Two of them lie in the wall of heaven, wherever the chart draws them. */
export function seatOf(id: EncounterId): Exclude<Quarter, 'beyond'> | 'immortal' | 'wall' {
  if (id === 'link' || id === 'desk') return 'wall';
  const { quarter } = homeOf(id);
  return quarter === 'beyond' ? 'immortal' : quarter;
}

/** Every line between two stars, which stops short of both, with the encounters that it joins. */
export const LINES = SKY.flatMap(({ figures }) => figures.flatMap(({ stars, links }) => links.map(([a, b]) => {
  const [[from, x, y, , bright], [to, u, v, , other]] = [stars[a], stars[b]];
  const far = Math.hypot(u - x, v - y);
  const [dx, dy] = [(u - x) / far, (v - y) / far];
  const [m, n] = [bright, other].map((magnitude) => 5 + 8 * sizeOf(magnitude));
  return { from, to, x1: x + m * dx, y1: y + m * dy, x2: u - n * dx, y2: v - n * dy };
})));

/** The hour circles, as an atlas rules them. */
export const HOURS = Array.from({ length: 24 }, (_, hour) => {
  const [x, y] = [Math.sin(hour * Math.PI / 12), Math.cos(hour * Math.PI / 12)];
  return `M${(160 * x).toFixed(1)} ${(160 * y).toFixed(1)}L${(479 * x).toFixed(1)} ${(479 * y).toFixed(1)}`;
}).join('');

/** The slip's round window, this many units across. */
export const WINDOW = 96;
/** The constellation of one encounter, fitted into that window. */
export function windowOn(id: EncounterId) {
  const { figure: { stars, links } } = homeOf(id);
  const [xs, ys] = [stars.map(([, x]) => x), stars.map(([, , y]) => y)];
  const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min(0.5, 68 / Math.hypot(east - west, south - north));
  const placed = stars.map(([star, x, y, , magnitude]) => ({
    id: star, radius: 4.2 * sizeOf(magnitude),
    x: WINDOW / 2 + (x - (west + east) / 2) * scale, y: WINDOW / 2 + (y - (north + south) / 2) * scale,
  }));
  const at = (index: number) => `${placed[index].x.toFixed(1)} ${placed[index].y.toFixed(1)}`;
  return { stars: placed, path: links.map(([a, b]) => `M${at(a)}L${at(b)}`).join('') };
}
