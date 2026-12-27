import type { Point } from '@daoyuan/world-map/atlas';
import { FIRES, type Ridge } from '../art/dragon';
import { lengthOf, samplesOf, type Fire, type Sample, type Vein } from '../life/living';
import type { Channel } from '../life/storm';
import { joined } from './meshes';
import { lengthOf as numbersIn, type RowName } from './pipelines';

/**
 * A band of triangles between the two sides of a line of so many points. It begins and ends with one that has no area, so that the next band can follow in the same strip.
 * `put` writes the numbers of a vertex into the list; some bands are made anew in every frame, so no vertex gets a list of its own.
 */
function stripOf(row: RowName, points: number, put: (list: Float32Array, at: number, index: number, side: number) => void): Float32Array {
  const size = numbersIn(row);
  const list = new Float32Array((points * 2 + 2) * size);
  put(list, 0, 0, -1);
  for (let index = 0; index < points; index += 1) {
    put(list, (index * 2 + 1) * size, index, -1);
    put(list, (index * 2 + 2) * size, index, 1);
  }
  put(list, (points * 2 + 1) * size, points - 1, 1);
  return list;
}

/** The vertices of a ribbon: where it lies from its origin, which way it runs, its side, and what its shader reads along it. */
export function ribbonOf(samples: readonly Sample[], [east, north]: Point): Float32Array {
  const last = samples.length - 1;
  const closed = Math.hypot(samples[0].x - samples[last].x, samples[0].y - samples[last].y) < 1e-6;
  const steps = samples.map(({ x, y }, index) => {
    const before = samples[index - 1] ?? samples[closed ? last - 1 : 0];
    const after = samples[index + 1] ?? samples[closed ? 1 : last];
    const [ax, ay, bx, by] = [x - before.x, y - before.y, after.x - x, after.y - y];
    const run = Math.hypot(after.x - before.x, after.y - before.y);
    // How it bends: the reciprocal of the radius of the turn, positive to the left.
    return { eastward: (ax + bx) / run, northward: (ay + by) / run, bend: (2 * (ax * by - ay * bx)) / (Math.hypot(ax, ay) * Math.hypot(bx, by) * run || 1), come: Math.hypot(ax, ay) };
  });
  // A bend leaves its inner side only so much room, and that side narrows no faster than the ribbon runs, or its edge would jump.
  const [right, left] = [-1, 1].map((side) => {
    const rooms = steps.map(({ bend }) => 1 / Math.max(side * bend, 1e-6));
    for (let index = 1; index <= last; index += 1) rooms[index] = Math.min(rooms[index], rooms[index - 1] + steps[index].come);
    for (let index = last; index > 0; index -= 1) rooms[index - 1] = Math.min(rooms[index - 1], rooms[index] + steps[index].come);
    return rooms;
  });
  return stripOf('ribbon', samples.length, (list, at, index, side) => {
    const [{ x, y, along, front }, { eastward, northward }] = [samples[index], steps[index]];
    list[at] = x - east;
    list[at + 1] = y - north;
    list[at + 2] = eastward;
    list[at + 3] = northward;
    list[at + 4] = side;
    list[at + 5] = along;
    list[at + 6] = front;
    list[at + 7] = (side < 0 ? right : left)[index];
  });
}

/** The vertices of a bolt's channels, as wide at their corners as between them. */
export const forkedOf = (channels: readonly Channel[]) => joined(channels.map(({ points, width, from }) => {
  const last = points.length - 1;
  return stripOf('stroke', points.length, (list, at, index, side) => {
    const [before, after] = [points[Math.max(0, index - 1)], points[Math.min(last, index + 1)]];
    const run = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1;
    list.set([...points[index], (before[1] - after[1]) / run, (after[0] - before[0]) / run, side, from + (1 - from) * (index / last), width], at);
  });
}));

/** The line of a vein, measured in 亿里: how far along its lights each point lies, and how far from the nearer end. */
function measured(points: readonly Point[], from: number): Sample[] {
  const samples = samplesOf({ form: 'curve', points });
  const length = lengthOf(samples);
  return samples.map(({ x, y, along }) => ({ x, y, along: from + along * length, front: Math.min(along, 1 - along) * length }));
}

/** The lines of a vein, each with the place in the row of lights at which it starts. */
export function linesOf({ paths, onward, join = 0, gap }: Vein): readonly (readonly Sample[])[] {
  const lines: Sample[][] = [];
  for (const [index, points] of paths.entries()) {
    const [[x, y], before] = [points[0], lines.at(-1)?.at(-1)];
    const away = (sample: Sample) => Math.hypot(sample.x - x, sample.y - y);
    const root = lines.flat().reduce<Sample | undefined>((nearest, sample) => (nearest && away(nearest) <= away(sample) ? nearest : sample), undefined);
    // A line of its own starts at any other place in the row.
    const from = onward && before ? before.along + away(before) : root && away(root) <= join ? root.along : index * gap * 7.3;
    lines.push(measured(points, from));
  }
  return lines;
}

/** The course of the light in the air around a line. It is as smooth as the light is wide, or it would fold over itself in the bends. */
export function airOf(line: readonly Sample[], width: number): readonly Sample[] {
  // Beyond its ends the line goes on as its own mirror image, so it keeps them and leaves them straight.
  const beyond = (end: Sample) => line.filter((sample) => sample !== end && Math.abs(sample.along - end.along) < width)
    .map((sample) => ({ ...sample, x: 2 * end.x - sample.x, y: 2 * end.y - sample.y, along: 2 * end.along - sample.along })).reverse();
  const whole = [...beyond(line[0]), ...line, ...beyond(line[line.length - 1])];
  let first = 0;
  return line.map((sample) => {
    while (whole[first].along <= sample.along - width) first += 1;
    let x = 0;
    let y = 0;
    let sum = 0;
    // Samples meet here by the hundred thousand, so nothing is packed into a list.
    for (let each = first; each < whole.length && whole[each].along < sample.along + width; each += 1) {
      const at = whole[each];
      // The samples do not lie equally close, so each counts for its stretch of the line.
      const weight = (1 - Math.abs(at.along - sample.along) / width) * ((whole[each + 1] ?? at).along - (whole[each - 1] ?? at).along);
      x += at.x * weight;
      y += at.y * weight;
      sum += weight;
    }
    return { ...sample, x: x / sum, y: y / sum };
  });
}

/** The vertices of a fire: a band that stands on its skyline. Its flames are read from one level, so they do not break where the skyline steps. */
export const curtainOf = ({ skyline, height }: Fire, [east, north]: Point) => {
  const [first, last] = [skyline[0][0], skyline[skyline.length - 1][0]];
  return stripOf('ribbon', skyline.length, (list, at, index, side) => {
    const [x, y] = skyline[index];
    list.set([x - east, y + height / 2 - north, 1, 0, side, x - first, Math.min(x - first, last - x), y - north], at);
  });
};

/** Two rows of flames stand on every edge of bone, the farther one smaller and shifted, so that none stands alone: how large each is, and how far it is shifted, as a share of its picture. */
const ROWS_OF_FIRE = [[0.68, 0.43], [1, 0]] as const;
/** How much of the height of its picture a flame fills, how far up in that it stands, and how many times as wide as high the picture is. */
const [FILLS, STANDS, WIDE] = [0.74, 0.13, FIRES.bones.frame[0] / FIRES.bones.frame[1]];
/** The vertices of the fire on edges of bone, which rises straight up however steep they are: where it is from its origin and which spot of the picture is there, then how late it catches, how far it is to the nearer end, in heights of a flame, and how many 亿里 the picture is wide. */
export const flamesOf = (ridges: readonly Ridge[], late: (spot: Point) => number, [east, north]: Point) => joined(ridges.flatMap((ridge, edge) => ROWS_OF_FIRE.map(([size, shift]) => {
  const [first, last] = [ridge[0][0], ridge[ridge.length - 1][0]];
  const wide = (ridge.reduce((sum, [, , high]) => sum + high, 0) / ridge.length) * (size / FILLS) * WIDE;
  return stripOf('flame', ridge.length, (list, at, index, side) => {
    const [x, y, high] = ridge[index];
    const up = (side + 1) / 2;
    list.set([x - east, y - north + ((up - STANDS) * high * size) / FILLS, x / wide + shift + edge * 0.377, up, late([x, y]), Math.min(Math.abs(x - first), Math.abs(x - last)) / high, wide], at);
  });
})));
