import * as z from 'zod';
import { FORTUNE_CATEGORIES } from './fortune';

const nonNegativeSafeIntegerSchema = z.number().int().safe().nonnegative();
const fortuneCategoryIdSchema = z.enum(FORTUNE_CATEGORIES.map(({ id }) => id));
const fortuneSourcePoolSchema = z.enum(FORTUNE_CATEGORIES.map(({ sourcePool }) => sourcePool));

const fortuneStatsSchema = z.object({
  fortuneCount: nonNegativeSafeIntegerSchema,
  byCategory: z.record(fortuneCategoryIdSchema, nonNegativeSafeIntegerSchema),
});
const fortuneCategorySummarySchema = z.object({
  id: fortuneCategoryIdSchema,
  label: z.string(),
  count: nonNegativeSafeIntegerSchema,
});
const fortuneRecordSchema = z.object({
  id: nonNegativeSafeIntegerSchema,
  category: fortuneCategoryIdSchema,
  categoryLabel: z.string(),
  sourcePool: fortuneSourcePoolSchema,
  spiritRoot: z.string().min(1).optional(),
  name: z.string(),
  description: z.string(),
});

export const fortuneCatalogSchema = z.object({
  stats: fortuneStatsSchema,
  categories: z.array(fortuneCategorySummarySchema),
  fortunes: z.array(fortuneRecordSchema),
});
