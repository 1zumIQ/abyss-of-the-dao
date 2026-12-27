import type { Point } from '@daoyuan/world-map/atlas';
import { CITY, CITY_SHEET } from '../art/city';
import { overlap } from '../art/ground';
import { CITY_PICTURES } from '../art/pictures';
import { CITY_TIME } from '../life/city';
import { chance, smooth } from '../math';
import { fitted } from './contents';
import type { Mesh } from './device';
import { createEased, EASE } from './eased';
import { areaOf, latest, type Look } from './look';
import { QUAD } from './meshes';
import type { Needs, Palette, WonderPainter } from './painter';
import { paintOpacity } from './pictures';

/** The shadow map alone, that and the city, and neither. */
const [SHADOWS, REBUILD, AFTERGLOW] = [[CITY_PICTURES.time], [CITY_PICTURES.time, CITY_PICTURES.city], []] as const;

/** Three visible faces of a block, from the lit top to the face that meets the painting. */
const BLOCK = Float32Array.of(
  0, 0, 1, 1.4,  0, 0, 0, 1.4,  1, 0, 1, 1.4,  1, 0, 0, 1.4,
  1, 0, 0, .55,  1, 0, 1, .55,  1, 1, 0, .55,  1, 1, 1, .55,
  1, 1, 1, 1,  1, 1, 0, 1,  1, 1, 0, 1,  1, 0, 0, 1,  0, 1, 0, 1,  0, 0, 0, 1,
);

/** Courses traced along the walls, gate piers and lintel in pixels of the city painting. */
function masonry() {
  const blocks: number[] = [];
  function wall(left: number, foot: number, right: number, end: number, rows: number, height: number) {
    const slope = (end - foot) / (right - left);
    for (let row = 0; row < rows; row++) {
      for (let x = left; x < right - 4;) {
        const seed = chance(blocks.length, row);
        const width = Math.min(right - x, (1.15 + seed * 1.62) * height);
        const middle = x + width / 2;
        const rise = (row + .5) * height;
        blocks.push(middle, foot + (middle - left) * slope - rise, width, height, slope, rise, chance(blocks.length, 17));
        x += width;
      }
    }
  }
  wall(264, 577, 514, 656, 4, 10);
  wall(684, 701, 788, 751, 4, 12);
  wall(793, 754, 1371, 548, 4, 10);
  wall(518, 689, 553, 701, 6, 14);
  wall(613, 717, 666, 725, 7, 15);
  wall(536, 624, 644, 642, 3, 12);
  return Float32Array.from(blocks);
}

/** Quadratic paths on the paving. The caravans keep their spacing, pedestrians pass one another.
 * Each end disappears under a gate, behind a roof or into the distance. Draw the nearest road last. */
function streets() {
  const rows: number[] = [];
  function road(from: Point, via: Point, to: Point, count: number, breadth: number, height: number, caravan = false) {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    for (let i = 0; i < count; i++) {
      const seed = rows.length;
      const lane = (chance(seed, 1) - .5) * breadth;
      const start = (i + chance(seed, 2) * (caravan ? .1 : .86)) / count;
      const pace = caravan ? 17 : (chance(seed, 3) < .5 ? -1 : 1) * (7 + 9 * chance(seed, 4));
      const kind = caravan ? 3 : Math.floor(chance(seed, 5) * 3);
      rows.push(from[0], from[1] + lane, to[0], to[1] + lane, via[0], via[1] + lane, start, pace / length,
        kind, height * (.86 + .26 * chance(seed, 6)), chance(seed, 7));
    }
  }
  road([835, 559], [871, 481], [906, 459], 26, 19, 8);
  road([696, 606], [784, 588], [848, 546], 56, 24, 9);
  road([743, 633], [789, 602], [869, 563], 38, 15, 10);
  road([560, 701], [583, 680], [603, 675], 10, 9, 10);
  road([196, 777], [280, 745], [369, 752], 22, 13, 10);
  road([346, 755], [479, 797], [580, 699], 46, 15, 11);
  road([251, 763], [293, 748], [347, 759], 3, 2, 20, true);
  road([340, 764], [453, 802], [588, 696], 7, 3, 22, true);
  road([754, 619], [788, 598], [847, 568], 4, 2, 15, true);
  road([384, 778], [476, 810], [604, 705], 31, 11, 11);
  return Float32Array.from(rows);
}

/** The buried city: its ruins, the wind and the shadows over them under the pointer, and the city that comes back for a while. */
export function createCity({ mesh, quad, surroundings: { grainMap }, show }: Palette): WonderPainter & Readonly<{ wind: number }> {
  const gaze = createEased();
  let [wind, moves] = [0, false];
  let sand: Mesh | undefined;
  let blocks: Mesh | undefined;
  let people: Mesh | undefined;
  const corners = { row: 'corner', data: QUAD } as const;
  const ruinsIn = latest((look: Look) => (overlap(look.ground, CITY.body) ? [fitted(CITY_PICTURES.ruins, look.scale)] : []));

  /** Prepare a mesh per frame. A passing pointer sets the sand in motion without building the walls or streets. */
  function* rebuild() {
    blocks = mesh({ row: 'block', data: BLOCK }, { row: 'course', data: masonry() });
    yield;
    people = mesh(corners, { row: 'street', data: streets() });
  }
  const preparing = rebuild();

  /** Hover needs the shadow map alone. The departing sand still samples the city. The final light needs neither sheet. */
  function sheetsAt(since: number | undefined): Needs['pictures'] | undefined {
    if (since === undefined) return wind > 0 ? SHADOWS : undefined;
    if (since < CITY_TIME.clear) return REBUILD;
    return since < CITY_TIME.daylight ? AFTERGLOW : undefined;
  }

  return {
    get wind() { return moves ? wind : 0; },
    draws: ['city', 'masonry', 'sand', 'street'],
    asleep: ruinsIn,
    needs({ look, now, pointed, awake: { city: since } }) {
      const stirring = since === undefined ? pointed === 'city' : since < CITY_TIME.last;
      const attention = gaze(Number(stirring), now, [stirring ? 1450 : 780, EASE.soft]);
      wind = since === undefined ? attention : Math.max(attention, smooth(since / .62)) * smooth((CITY_TIME.last - since) / 1.4);
      const pictures = ruinsIn(look).length ? sheetsAt(since) : undefined;
      moves = pictures !== undefined;
      if (!pictures) return undefined;
      if (pictures !== AFTERGLOW && !sand) sand = mesh(corners, { row: 'seed', data: Float32Array.from({ length: 2048 * 4 }, (_, i) => chance(i, 83)) });
      else if (pictures === REBUILD && !people) preparing.next();
      return { pictures, waits: since !== undefined && since >= CITY_TIME.first };
    },
    paint(draw, { now, look, awake }) {
      const [ruins] = ruinsIn(look);
      if (!ruins) return;
      const area = areaOf(look, CITY.body);
      const [x, y, width, height] = area;
      const stones = show(ruins, now);
      if (stones) {
        const { top, bottom } = CITY_SHEET;
        const row = height / CITY_SHEET.height;
        draw({ pipeline: 'inset', mesh: quad, textures: { picture: stones.texture },
          numbers: { area: [x, y + row * top, width, row * (bottom - top)], opacity: paintOpacity(now - stones.since) } });
      }
      const sheets = moves ? sheetsAt(awake.city) : undefined;
      if (!sheets) return;
      const [map, city] = [CITY_PICTURES.time, CITY_PICTURES.city].map((picture) => (sheets.includes(picture) ? show(picture, now) : undefined));
      if (sheets !== AFTERGLOW && !map) return;
      // Where it has come only just before the first stone, the city fades in under the shadows and the wind that are there already.
      const arrival = city ? paintOpacity(now - city.since) : 0;
      const since = awake.city ?? -1;
      const textures = { picture: city?.texture ?? grainMap, home: map?.texture ?? grainMap, grainMap };
      const numbers = { area, since, wind, arrival, opacity: map ? paintOpacity(now - map.since) : 1 };
      draw({ pipeline: 'city', mesh: quad, numbers, textures });
      if (blocks && city && since < CITY_TIME.gate) draw({ pipeline: 'masonry', mesh: blocks, numbers, textures });
      if (people && city && since > CITY_TIME.crowd && since < CITY_TIME.buried) draw({ pipeline: 'street', mesh: people, numbers, textures });
      if (sand && (wind > 0 || (city && since >= CITY_TIME.wind))) draw({ pipeline: 'sand', mesh: sand, numbers, textures });
    },
  };
}
