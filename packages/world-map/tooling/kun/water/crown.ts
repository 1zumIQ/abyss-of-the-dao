import { mix } from '@daoyuan/world-map/ui/tooling';
import { diceOf } from './dice';
import { degrees, smoothstep, type Place } from './numbers';
import { sheet, type Life, type Sheet, type Strand } from './sheet';
import { fingersOn } from './tongues';

type Range = readonly [least: number, most: number];
/**
 * A crown of water that opens round a spot of the sea: one thin wall all round, torn along its rim, out of which tongues of unlike length break away. It is born as a bud, and its foot runs outwards while it opens.
 */
type Crown = Readonly<{
  middle: Place;
  /** How far from that its foot stands when it is open, and at first, as a share of that. */
  radius: number;
  from: number;
  life: Life;
  /** How high its wall is, and how far that leans outwards, in degrees. */
  high: number;
  leans: number;
  /** How many tongues there are all round, how many times as high as the wall they are, and how far they curl over, in degrees. */
  tongues: number;
  higher: Range;
  curls: Range;
  /** How far it bends the other way when it is born, as a share of how far it bends in the end. Then the sea swells up in a dome at first, which breaks open at its top. */
  closed?: number;
  order: number;
  seed: number;
}>;

/** A strand of it from its foot: how far outwards it goes, and how high. */
function strandOf(long: number, leans: number, curls: number, near: boolean): Strand {
  let [out, up] = [0, 0];
  return Array.from({ length: 10 }, (_, spot) => {
    const q = spot / 9;
    if (spot > 0) {
      // At first it leans a little inwards.
      const way = degrees(98 - (leans + 8) * smoothstep(0, 0.55, q) - curls * Math.max(0, (q - 0.45) / 0.55) ** 1.7);
      [out, up] = [out + (Math.cos(way) * long) / 9, up + (Math.sin(way) * long) / 9];
    }
    // Of the far side one sees the hollow, and of the near one its back.
    return [out, up, near ? 0.34 + 0.3 * q : 0.22 + 0.36 * q] as const;
  });
}

/** All sheets of a crown. */
export function crownOf({ middle, radius, from, life, high, leans, tongues, higher, curls, closed, order, seed }: Crown): readonly Sheet[] {
  const dice = diceOf(seed);
  const [comes, stands, falls, gone] = life;
  /** What stands at such a bearing. What is nearer to the viewer lies over what is behind it. */
  const standsAt = (bearing: number) => {
    const depth = Math.sin(degrees(bearing));
    return { near: depth < 0, order: order - 10 * depth, north: 0, ...(closed === undefined ? { curls: 0.15, grows: 0.35 } : { curls: -closed, grows: 0.24, swells: true }) };
  };
  const walls = Array.from({ length: 8 }, (_, piece) => {
    const at = 23 + 45 * piece;
    const { order: place, ...common } = standsAt(at);
    const strands = Array.from({ length: 6 }, () => strandOf(high * dice.between(0.5, 1), leans * dice.between(0.7, 1.3), 24, common.near));
    const late = closed === undefined ? 0 : dice.between(0, 0.1);
    const around = (half: number) => strands.map((__, strand) => at + mix(-half, half, strand / 5));
    return sheet({
      ...common, strands, life: [comes + 0.5 * late, stands + late, falls + 0.5 * late, gone], ring: { middle, radius, from, begins: around(31), ends: around(34).map((bearing) => bearing + dice.between(-5, 5)) },
      torn: 0.5, sides: [0, 0], merges: [34, 34], foot: common.near ? 0.05 : 0.18, order: place + 0.1 * piece, seed: seed + 7 * piece,
    });
  });
  const broken = Array.from({ length: tongues }, (_, tongue) => {
    const at = ((tongue + dice.between(-0.28, 0.28)) * 360) / tongues + 8;
    const { order: place, ...common } = standsAt(at);
    const [half, long, turn] = [dice.between(13, 25), high * dice.between(...higher), dice.between(...curls)];
    // It sweeps to the side to which it leans in the picture, or it would stand there as a cone.
    const sweep = (Math.cos(degrees(at)) > 0 === common.near ? 1 : -1) * dice.between(6, 24);
    const strands = [0.8, 0.97, 1, 0.9, 0.72].map((share) => strandOf(long * share, leans * dice.between(0.9, 1.4), turn, common.near));
    const late = dice.between(0, 0.16);
    const own = sheet({
      ...common, strands, life: [comes + 0.06 + late, stands + 0.5 * late, falls + 0.4 * late, gone],
      ring: { middle, radius: radius + 4, from, begins: [-1, -0.5, 0, 0.5, 1].map((side) => at + side * half), ends: [-0.42, -0.2, 0, 0.2, 0.42].map((side) => at + sweep + side * half) },
      torn: 0.4, sides: [5, 0], merges: [14, 34], foot: common.near ? 0.12 : 0.3, foam: 0.7, order: place + 0.5 + 0.01 * tongue, seed: seed + 100 + 5 * tongue,
    });
    return [own, ...fingersOn(own, { many: 3, v: [0.66, 0.9], long: [22, 84], wide: [8, 20], bends: [-130, 130], leans: [-28, 28], seed: seed + 300 + 11 * tongue })];
  });
  return [...walls, ...broken.flat()];
}
