import * as z from 'zod';

import { managedImageSchema } from '@daoyuan/content/images';

import { LORE_CATEGORIES } from './lore';

const nonNegativeSafeIntegerSchema = z.number().int().safe().nonnegative();

/** One builtin Lore entry as the generated catalog and the Wiki Dataset carry it. */
export const loreRecordSchema = z.object({
  id: nonNegativeSafeIntegerSchema,
  category: z.enum(LORE_CATEGORIES),
  title: z.string(),
  keys: z.array(z.string()),
  enabled: z.boolean(),
  sourceComment: z.string(),
  rawText: z.string(),
  images: z.array(managedImageSchema),
});

export const loreStatsSchema = z.object({
  sourceEntries: nonNegativeSafeIntegerSchema,
  loreCount: nonNegativeSafeIntegerSchema,
  byCategory: z.record(loreRecordSchema.shape.category, nonNegativeSafeIntegerSchema),
});

export const loreIndexEntrySchema = loreRecordSchema.pick({
  id: true,
  category: true,
  title: true,
  keys: true,
});
