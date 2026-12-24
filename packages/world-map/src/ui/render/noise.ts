import { chance, smooth } from '../life/living';
import type { Pixels } from './device';

const CHANNELS = 4;
/** Cells of the finest of its octaves, and how far apart the rows of the chance numbers of two octaves start. */
const [FINEST, APART] = [64, 97];

/** Four fields of soft tileable noise, one per channel. */
export function noise(side: number): Pixels {
  const lattice = Array.from({ length: CHANNELS }, (_, channel) => Float32Array.from({ length: FINEST * (FINEST + APART) }, (__, index) => chance(channel, index)));
  const sums = new Float64Array(side * side * CHANNELS);
  let weight = 0;
  for (let cells = 4, share = 1; cells <= FINEST; cells *= 2, share *= 0.52) {
    weight += share;
    // The cell a pixel lies in, the next one, and how far it is on its way there; the same along both sides.
    const steps = Array.from({ length: side }, (_, pixel) => {
      const place = (pixel / side) * cells;
      const cell = Math.floor(place);
      return { cell, next: (cell + 1) % cells, part: smooth(place - cell) };
    });
    for (const [y, down] of steps.entries()) {
      const [upper, lower] = [(down.cell + APART) * cells, (down.next + APART) * cells];
      for (const [x, { cell, next, part }] of steps.entries()) {
        for (let channel = 0; channel < CHANNELS; channel += 1) {
          const field = lattice[channel];
          sums[(y * side + x) * CHANNELS + channel] += share * (
            (field[upper + cell] * (1 - part) + field[upper + next] * part) * (1 - down.part) + (field[lower + cell] * (1 - part) + field[lower + next] * part) * down.part
          );
        }
      }
    }
  }
  return { width: side, height: side, data: Uint8Array.from(sums, (sum) => Math.round(255 * smooth((sum / weight - 0.18) / 0.64))) };
}
