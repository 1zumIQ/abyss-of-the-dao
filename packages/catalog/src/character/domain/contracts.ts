import { z } from 'zod';
import {
  imageCommentSchema,
  imageNameSchema,
} from '@daoyuan/catalog/images';

export const GENDERS = ['男', '女', '未知'] as const;
export const WORLDS = ['玄天界', '仙界', '未知'] as const;
export const REALM_TIERS = [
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
  '真仙境',
  '金仙境',
  '玄仙境',
  '仙帝境',
  '半步超脱境',
  '超脱境',
  '未知',
] as const;

export type Gender = (typeof GENDERS)[number];
export type World = (typeof WORLDS)[number];
export type RealmTier = (typeof REALM_TIERS)[number];

const positiveSafeIntegerSchema = z.number().int().safe().positive();

export const characterImageSizeSchema = z.object({
  width: positiveSafeIntegerSchema,
  height: positiveSafeIntegerSchema,
});

const managedImageAssetSchema = z.strictObject({
  url: z.string().url(),
  width: positiveSafeIntegerSchema,
  height: positiveSafeIntegerSchema,
  blurDataURL: z.string().regex(/^data:image\/webp;base64,/u),
  og: z.strictObject({
    url: z.string().url(),
    width: positiveSafeIntegerSchema,
    height: positiveSafeIntegerSchema,
  }),
});

export const characterImageSchema = managedImageAssetSchema.extend({
  theme: imageNameSchema,
  tags: z.array(imageNameSchema).refine(
    (tags) => new Set(tags).size === tags.length,
    'Image tags must be unique',
  ),
  comment: imageCommentSchema.optional(),
});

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
  images: z.array(characterImageSchema),
});

export type CharacterImageSize = z.infer<typeof characterImageSizeSchema>;
export type CharacterImage = z.infer<typeof characterImageSchema>;
/** Managed image projection consumed by presentation components that do not need source metadata. */
export type PortraitAsset = z.infer<typeof managedImageAssetSchema>;
export type CharacterRecord = z.infer<typeof characterRecordSchema>;
