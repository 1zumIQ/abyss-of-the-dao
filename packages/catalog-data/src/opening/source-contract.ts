import { z } from 'zod';

export const OPENING_POOL_NAMES = [
  'trueFortunePresets', 'restrictedFortunePresets', 'femaleEroPresets',
  'neutralEroPresets', 'maleEroPresets', 'heavyEroFemalePresets', 'heavyEroPresets',
] as const;
const sourceFortuneSchema = z.object({ name: z.string(), desc: z.string() }).strict();
export const openingSourceDataSchema = z.object({
  trueFortunePresets: z.array(sourceFortuneSchema), restrictedFortunePresets: z.array(sourceFortuneSchema),
  femaleEroPresets: z.array(sourceFortuneSchema), neutralEroPresets: z.array(sourceFortuneSchema),
  maleEroPresets: z.array(sourceFortuneSchema), heavyEroFemalePresets: z.array(sourceFortuneSchema),
  heavyEroPresets: z.array(sourceFortuneSchema),
  spiritRootConfig: z.object({
    attributes: z.array(z.string()),
    grades: z.array(z.object({ name: z.string(), probability: z.number(), class: z.string(), desc: z.string() })),
  }),
});
export type OpeningSourceData = z.infer<typeof openingSourceDataSchema>;
export const openingBuiltinSnapshotSchema = z.object({
  base: openingSourceDataSchema,
  changes: z.array(z.object({ pool: z.enum(OPENING_POOL_NAMES), index: z.number().int().nonnegative(), value: sourceFortuneSchema })),
});
