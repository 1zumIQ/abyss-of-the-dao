import { z } from 'zod';
import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';

export const openingCoreVersionSchema = z.enum(OPENING_CORE_VERSIONS);
/** The alternate greeting that a card must list exactly for the Creator to open in it. */
export const OPENING_CREATOR_GREETING = '[重塑仙缘]';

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
// Private build-embedded projection: every supported core must have a full snapshot.
export const openingBuiltinSnapshotSchema = z.record(openingCoreVersionSchema, openingSourceDataSchema);
