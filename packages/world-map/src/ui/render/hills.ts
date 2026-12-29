import { chance } from '../math';
import type { Pixels } from './device';

/** Cells along a side. */
const CELLS = 4;

/**
 * Hills that are round on top and meet in creases: the forms of billows. An edge drawn along such a field is a row of scallops with a cusp between each two, as a brush would draw it, where an even noise only gives a wobbling line.
 * In red how high it is, in green and blue how steeply it falls to the east and to the south, where the middle is level, and in alpha how far the next crease is. It repeats.
 */
export function* hills(side: number): Generator<undefined, Pixels> {
  const data = new Uint8Array(side * side * 4);
  const spots = Array.from({ length: CELLS * CELLS }, (_, cell) => [chance(0, cell, 71), chance(0, cell, 72), .8 + .4 * chance(0, cell, 73)]);
  for (let y = 0; y < side; y++) {
    const v = (y + .5) / side * CELLS;
    for (let x = 0; x < side; x++) {
      const u = (x + .5) / side * CELLS;
      let [near, next, falls, sinks] = [9, 9, 0, 0];
      for (let row = Math.floor(v) - 1; row <= v + 1; row++) {
        for (let column = Math.floor(u) - 1; column <= u + 1; column++) {
          const [east, north, wide] = spots[((row + CELLS) % CELLS) * CELLS + (column + CELLS) % CELLS];
          const [across, down] = [u - column - east, v - row - north];
          const far = (across ** 2 + down ** 2) * wide;
          if (far < near) [near, next, falls, sinks] = [far, near, across * wide, down * wide];
          else if (far < next) next = far;
        }
      }
      data.set([255 * Math.max(0, 1 - near), 127.5 + 127.5 * falls, 127.5 + 127.5 * sinks, 255 * Math.min(1, Math.sqrt(next) - Math.sqrt(near))], (y * side + x) * 4);
    }
    if (y % 16 === 15) yield;
  }
  return { width: side, height: side, data };
}
