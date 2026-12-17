import { z } from 'zod';
import { FORTUNE_CATEGORIES } from '@daoyuan/content/fortune/domain';
import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';

export const openingCoreVersionSchema = z.enum(OPENING_CORE_VERSIONS);
/** The alternate greeting that a card must list exactly for the Creator to open in it. */
export const OPENING_CREATOR_GREETING = '[重塑仙缘]';

export const OPENING_POOL_NAMES = FORTUNE_CATEGORIES
  .filter((category) => !('roots' in category))
  .map(({ sourcePool }) => sourcePool);
const sourceFortuneSchema = z.strictObject({ name: z.string(), desc: z.string() });
export type OpeningSourceFortune = z.output<typeof sourceFortuneSchema>;

const poolSchema = z.array(sourceFortuneSchema);
const pools = Object.fromEntries(OPENING_POOL_NAMES.map((name) => [name, poolSchema])) as
  Record<typeof OPENING_POOL_NAMES[number], typeof poolSchema>;

const companions = FORTUNE_CATEGORIES.filter((category) => 'roots' in category);
const companionKind = z.enum(companions.map(({ id }) => id));
export function openingCompanionCategory(kind: z.output<typeof companionKind>) {
  return companions.find(category => category.id === kind)!;
}

const bonuses = z.record(z.string(), sourceFortuneSchema.extend({ remaining: z.literal(1) }));
export const openingSourceDataSchema = z.object({
  ...pools,
  spiritRootConfig: z.object({
    attributes: z.array(z.string()),
    normalTiandao: z.array(z.string()).optional(),
    jiuqiTiandao: z.array(z.string()).optional(),
    tiandaoBonusFortunes: bonuses.optional(),
    jiuqiBonusFortunes: bonuses.optional(),
    grades: z.array(z.object({ type: companionKind.optional(), name: z.string(), probability: z.number(), class: z.string(), desc: z.string() })),
  }).refine((roots) => roots.grades.every(({ type, class: style }) => {
    if (!type) return !companions.some(({ id }) => id === style);
    const category = openingCompanionCategory(type);
    const pool = roots[category.roots];
    const map = roots[category.sourcePool];
    return pool?.length && map && pool.every((root) => Object.hasOwn(map, root));
  }), 'Special spirit roots require their matching companion fortunes'),
});
export type OpeningSourceData = z.infer<typeof openingSourceDataSchema>;
// Private build-embedded projection: every supported core must have a full snapshot.
export const openingBuiltinSnapshotSchema = z.record(openingCoreVersionSchema, openingSourceDataSchema);
