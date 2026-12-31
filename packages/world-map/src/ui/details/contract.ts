import * as z from 'zod';
import { renderers, stages, tiles } from './inputs';

const count = z.number();
const flag = z.boolean();
const text = z.string();

const backend = { api: z.enum(renderers), format: text };
const graphics = z.object({
  ...backend,
  renderer: text,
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

const tile = z.enum(tiles);
const stage = z.enum(stages);
const stats = z.object({ colors: count, nonblack: count, green: count, error: z.optional(count), referenceNonblack: z.optional(count) });
const result = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('device'), ...backend }),
  z.object({ kind: z.literal('sample'), tile, stage, levels: z.array(stats).check(z.minLength(1)), repeated: z.optional(flag) }),
  z.object({ kind: z.literal('blocks'), tile, total: count, different: count, empty: count }),
  z.object({ kind: z.literal('failure'), tile: z.optional(tile), stage: z.union([stage, z.enum(['device', 'worker', 'timeout'])]) }),
]);
export const response = z.object({ results: z.array(result), done: flag });
export type CheckReply = z.output<typeof response>;
export type Result = z.output<typeof result>;
export type Stage = z.output<typeof stage>;
export type Tile = z.output<typeof tile>;
