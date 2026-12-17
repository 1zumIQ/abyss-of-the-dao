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
const bonuses = z.record(z.string(), sourceFortuneSchema.extend({ remaining: z.literal(1) }));
export const openingSourceDataSchema = z.object({
  trueFortunePresets: z.array(sourceFortuneSchema), restrictedFortunePresets: z.array(sourceFortuneSchema),
  femaleEroPresets: z.array(sourceFortuneSchema), neutralEroPresets: z.array(sourceFortuneSchema),
  maleEroPresets: z.array(sourceFortuneSchema), heavyEroFemalePresets: z.array(sourceFortuneSchema),
  heavyEroPresets: z.array(sourceFortuneSchema),
  spiritRootConfig: z.object({
    attributes: z.array(z.string()),
    normalTiandao: z.array(z.string()).optional(),
    jiuqiTiandao: z.array(z.string()).optional(),
    tiandaoBonusFortunes: bonuses.optional(),
    jiuqiBonusFortunes: bonuses.optional(),
    grades: z.array(z.object({ type: z.enum(['tiandao', 'jiuqi']).optional(), name: z.string(), probability: z.number(), class: z.string(), desc: z.string() })),
  }).refine((roots) => roots.grades.every(({ type, class: style }) => {
    if (!type) return style !== 'tiandao' && style !== 'jiuqi';
    const pool = type === 'jiuqi' ? roots.jiuqiTiandao : roots.normalTiandao;
    const map = type === 'jiuqi' ? roots.jiuqiBonusFortunes : roots.tiandaoBonusFortunes;
    return pool?.length && map && pool.every((root) => Object.hasOwn(map, root));
  }), 'Special spirit roots require their matching companion fortunes'),
});
export type OpeningSourceData = z.infer<typeof openingSourceDataSchema>;
// Private build-embedded projection: every supported core must have a full snapshot.
export const openingBuiltinSnapshotSchema = z.record(openingCoreVersionSchema, openingSourceDataSchema);
