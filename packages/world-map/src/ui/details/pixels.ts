import type * as Cause from 'effect/Cause';
import type * as Effect from 'effect/Effect';
import type * as Scope from 'effect/Scope';
import type { Result, Stage, Tile } from './contract';
import { side } from './inputs';

export const mips = [0, 1, 2] as const;
export type Send = (result: Result) => void;
type Pixels = Uint8Array<ArrayBuffer>;
export type Samples = (stage: Stage, levels: Pixels[], reference?: Pixels[]) => void;
export type Check = (bitmap: ImageBitmap, tile: Tile, samples: Samples) => Effect.Effect<void, Cause.UnknownError, Scope.Scope>;

const rgbAt = (data: Pixels, i: number) => data[i] * 65536 + data[i + 1] * 256 + data[i + 2];

function measure(data: Pixels, reference?: Pixels) {
  let nonblack = 0, referenceNonblack = 0, green = 0, difference = 0;
  const colors = new Set<number>();
  for (let i = 0; i < data.length; i += 4) {
    const rgb = rgbAt(data, i);
    colors.add(rgb);
    if (rgb) nonblack++;
    green += data[i + 1];
    if (reference) {
      if (rgbAt(reference, i)) referenceNonblack++;
      for (let c = i; c < i + 3; c++) difference += Math.abs(data[c] - reference[c]);
    }
  }
  const mean = (sum: number) => Math.round(sum * 100 / (data.length / 4)) / 100;
  return { colors: colors.size, nonblack, green: mean(green), ...(reference && { referenceNonblack, error: mean(difference / 3) }) };
}

/** Compare the final samples in the worker. Only the counts and verdict cross to the page. */
export function collectSamples(send: Send) {
  let previous: Pixels | undefined;
  return (tile: Tile): Samples => (stage, levels, reference) => {
    const pixels = levels[0];
    // WebGPU unmaps each tile after the check. Only its first filtered sample must survive for comparison.
    let repeated: boolean | undefined;
    if (stage === 'sampled') {
      if (previous) repeated = previous.every((byte, index) => byte === pixels[index]);
      else previous = pixels.slice();
    }
    send({ kind: 'sample', tile, stage, levels: levels.map((data, i) => measure(data, reference?.[i])), repeated });
  };
}

export function decoded(bitmap: ImageBitmap) {
  const context = new OffscreenCanvas(side, side).getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('No 2D context for image readback');
  context.drawImage(bitmap, 0, 0, side, side);
  return new Uint8Array(context.getImageData(0, 0, side, side).data.buffer);
}
