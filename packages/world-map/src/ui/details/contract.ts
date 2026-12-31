import * as z from 'zod';
import { renderers, tiles } from './inputs';

const count = z.number();
const flag = z.boolean();
const text = z.string();

const graphics = z.object({
  api: z.enum(renderers),
  renderer: text,
  format: text,
  maxTexture: count,
  features: z.array(text),
});

/** Sampled only on request, in the thread which owns the live canvas. */
export const snapshot = z.object({
  thread: z.enum(['worker', 'page']),
  ready: flag, still: flag, lost: flag, software: flag,
  width: count, height: count, ratio: count, resting: count, moving: count,
  scale: count, graphics: z.nullable(graphics),
  pictures: z.nullable(z.object({ loaded: count, loading: count, uploading: count, failed: count, bytes: count })),
});
export type Snapshot = z.output<typeof snapshot>;
export type GraphicsInfo = z.output<typeof graphics>;

export const stages = ['decoded', 'uploaded', 'compressed', 'sampled'] as const;
const tile = z.enum(tiles);
const stage = z.enum(stages);
const stats = z.object({ colors: count, nonblack: count, green: count, error: z.optional(count) });
export const response = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('device'), api: graphics.shape.api, format: text }),
  z.object({ kind: z.literal('sample'), tile, stage, levels: z.array(stats).check(z.minLength(1)), repeated: z.optional(flag) }),
  z.object({ kind: z.literal('blocks'), tile, total: count, different: count, empty: count, first: z.array(count) }),
  z.object({ kind: z.literal('failure'), tile: z.optional(tile), stage: z.union([stage, z.enum(['device', 'worker', 'timeout'])]) }),
  z.object({ kind: z.literal('done') }),
]);
export type Result = z.output<typeof response>;
export type Stage = z.output<typeof stage>;
export type Tile = z.output<typeof tile>;
