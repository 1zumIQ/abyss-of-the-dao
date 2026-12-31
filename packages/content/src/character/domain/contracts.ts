import * as z from 'zod';
import {
  managedImageSchema,
  type ManagedImage,
  type ManagedImageAsset,
} from '@daoyuan/content/images';

export const GENDERS = ['男', '女', '未知'] as const;
export const WORLDS = ['玄天界', '仙界', '未知'] as const;
export const XUANTIAN_REALM_TIERS = [
  '凡人',
  '炼气期',
  '筑基期',
  '金丹期',
  '元婴期',
  '化神期',
  '炼虚期',
  '合体期',
  '大乘期',
  '渡劫期',
] as const;
export const IMMORTAL_REALM_TIERS = [
  '真仙境',
  '金仙境',
  '玄仙境',
  '仙帝境',
  '半步超脱境',
  '超脱境',
] as const;
/** Every tier, lowest first; the order is the sort weight and the filter order. */
export const REALM_TIERS = [...XUANTIAN_REALM_TIERS, ...IMMORTAL_REALM_TIERS, '未知'] as const;

export type Gender = (typeof GENDERS)[number];
export type World = (typeof WORLDS)[number];
export type RealmTier = (typeof REALM_TIERS)[number];

const positiveSafeIntegerSchema = z.number().int().safe().positive();

const characterRecordBaseShape = {
  id: positiveSafeIntegerSchema,
  name: z.string().min(1),
  aliases: z.array(z.string()),
  enabled: z.boolean(),
  sourceComment: z.string(),
  description: z.string().optional(),
  identity: z.string().optional(),
  position: z.string().optional(),
  appearance: z.string().optional(),
  personality: z.string().optional(),
  ability: z.string().optional(),
  deeds: z.string().optional(),
  affiliation: z.string(),
  affiliations: z.array(z.string()).optional(),
  gender: z.enum(GENDERS),
  world: z.enum(WORLDS),
  realm: z.string(),
  realmTier: z.enum(REALM_TIERS),
  rawText: z.string(),
} as const;

export const characterRecordSchema = z.strictObject({
  ...characterRecordBaseShape,
  images: z.array(managedImageSchema),
});

export type CharacterImage = ManagedImage;
/** Managed image projection consumed by presentation components that do not need source metadata. */
export type PortraitAsset = ManagedImageAsset;
export type CharacterRecord = z.infer<typeof characterRecordSchema>;

const nonNegativeSafeIntegerSchema = z.number().int().safe().nonnegative();

export const characterStatsSchema = z.object({
  sourceEntries: nonNegativeSafeIntegerSchema,
  characterCount: nonNegativeSafeIntegerSchema,
  imageCount: nonNegativeSafeIntegerSchema,
  excludedEntries: nonNegativeSafeIntegerSchema,
  namelessCount: nonNegativeSafeIntegerSchema,
  missingGenderCount: nonNegativeSafeIntegerSchema,
  missingRealmCount: nonNegativeSafeIntegerSchema,
  missingImageCount: nonNegativeSafeIntegerSchema,
  femalePortraitVariantCount: nonNegativeSafeIntegerSchema.optional(),
});
