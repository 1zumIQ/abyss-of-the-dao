import * as z from 'zod';
import {
  IMAGE_COMMENT_MAX_LENGTH,
  IMAGE_NAME_MAX_LENGTH,
  IMAGE_BLUR_DATA_URL_MAX_LENGTH,
} from './limits';

export const IMAGE_INDEX_SCHEMA_VERSION = 2 as const;

const imageTextPattern = /^\S(?:[\s\S]*\S)?$/u;

export const imageNameSchema = z.string()
  .min(1)
  .max(IMAGE_NAME_MAX_LENGTH)
  .regex(imageTextPattern);

export const imageCommentSchema = z.string()
  .min(1)
  .max(IMAGE_COMMENT_MAX_LENGTH)
  .regex(imageTextPattern);

export const imageUrlSchema = z.string().regex(/^https:\/\/[^\s|]+$/u);

/** What an author says about an image, in a source index and on the managed image made from it. */
const imageMetadataShape = {
  theme: imageNameSchema,
  tags: z.array(imageNameSchema).refine(
    (tags) => new Set(tags).size === tags.length,
    'Image tags must be unique',
  ),
  comment: imageCommentSchema.optional(),
};

export const imageSchemaV2 = z.strictObject({
  url: imageUrlSchema,
  ...imageMetadataShape,
});

/** The placeholder every image normalizer writes: a bounded Base64 WebP data URL. */
export const imageBlurDataUrlSchema = z.string()
  .max(IMAGE_BLUR_DATA_URL_MAX_LENGTH)
  .regex(
    /^data:image\/webp;base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u,
    'Image blurDataURL must be a Base64-encoded WebP data URL',
  );

const positiveSafeIntegerSchema = z.number().int().safe().positive();

export const managedImageSizeSchema = z.object({
  width: positiveSafeIntegerSchema,
  height: positiveSafeIntegerSchema,
});

export const managedImageAssetSchema = z.strictObject({
  url: z.string().url(),
  ...managedImageSizeSchema.shape,
  blurDataURL: z.string().regex(/^data:image\/webp;base64,/u),
  og: z.strictObject({
    url: z.string().url(),
    ...managedImageSizeSchema.shape,
  }),
});

export const managedImageSchema = managedImageAssetSchema.extend(imageMetadataShape);

/**
 * The Open Graph derivative of a managed image, stated once. Builtin's `sharp`
 * CLI and Workshop's Images binding both execute it on the normalized image;
 * an encoder option that only one of them has is not part of it.
 */
export const MANAGED_IMAGE_OG_PROFILE = Object.freeze({
  format: 'jpeg' as const,
  width: 512,
  fit: 'inside' as const,
  withoutEnlargement: false,
  quality: 88,
});

/** No portrait comes near this; it bounds what an untrusted extreme aspect ratio can ask for. */
export const MANAGED_IMAGE_OG_MAX_HEIGHT = 2048;

/** Names the profile in derived resource names, so a changed profile never reuses an old name. */
export const MANAGED_IMAGE_OG_PROFILE_KEY =
  `og-${MANAGED_IMAGE_OG_PROFILE.width}w-q${MANAGED_IMAGE_OG_PROFILE.quality}` as const;

/**
 * The exact size of an image's OG derivative: the profile width, the height
 * that keeps the aspect ratio, and the centre of anything taller than the
 * bound. Both executors must produce this size, so `og` needs no measurement.
 */
export function managedImageOgSize(source: ManagedImageSize): ManagedImageSize {
  const { width } = MANAGED_IMAGE_OG_PROFILE;
  const height = Math.max(1, Math.round((source.height * width) / source.width));
  return { width, height: Math.min(height, MANAGED_IMAGE_OG_MAX_HEIGHT) };
}

export const imageEntitySchemaV2 = z.strictObject({
  type: z.enum(['character', 'sect']),
  images: z.tuple([imageSchemaV2], imageSchemaV2).readonly(),
});

const imageEntitiesSchemaV2 = z.unknown().transform((value, context) => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    context.addIssue({ code: 'custom', message: 'Image index entities must be an object' });
    return z.NEVER;
  }

  const entries = Object.entries(value);
  if (entries.length === 0) {
    context.addIssue({ code: 'custom', message: 'Image index entities must not be empty' });
    return z.NEVER;
  }

  const decoded: [string, ImageEntityV2][] = [];
  for (const [name, entity] of entries) {
    const nameResult = imageNameSchema.safeParse(name);
    const entityResult = imageEntitySchemaV2.safeParse(entity);
    if (!nameResult.success) {
      for (const issue of nameResult.error.issues) {
        context.addIssue({ ...issue, path: [name, ...issue.path] });
      }
    }
    if (!entityResult.success) {
      for (const issue of entityResult.error.issues) {
        context.addIssue({ ...issue, path: [name, ...issue.path] });
      }
    }
    if (nameResult.success && entityResult.success) {
      decoded.push([nameResult.data, entityResult.data]);
    }
  }

  if (decoded.length !== entries.length) return z.NEVER;
  // Object.fromEntries uses CreateDataProperty, so JSON own keys such as
  // "__proto__", "constructor", and "toString" remain ordinary data keys.
  return Object.fromEntries(decoded);
});

export const imageIndexSchemaV2 = z.strictObject({
  schemaVersion: z.literal(IMAGE_INDEX_SCHEMA_VERSION),
  data: z.strictObject({
    entities: imageEntitiesSchemaV2,
  }),
});

export type ImageV2 = z.infer<typeof imageSchemaV2>;
export type ImageEntityV2 = z.infer<typeof imageEntitySchemaV2>;
export type ImageIndexV2 = z.infer<typeof imageIndexSchemaV2>;
export type ManagedImageSize = z.infer<typeof managedImageSizeSchema>;
export type ManagedImageAsset = z.infer<typeof managedImageAssetSchema>;
export type ManagedImage = z.infer<typeof managedImageSchema>;
