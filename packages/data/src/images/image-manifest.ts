import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { MANAGED_IMAGE_OG_PROFILE } from '@daoyuan/content/images';
import {
  REGISTERED_VERSION_KEYS,
  type ConcreteVersionKey,
} from '@daoyuan/content/versioning';
import {
  createCurrentVersionedEnvelopeCodec,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { catalogDataPath } from '@daoyuan/data/paths';
import {
  IMAGE_LQIP_PROFILE,
  LOSSLESS_IMAGE_NORMALIZER_PROFILE,
} from '@daoyuan/data/image-normalizer-profile';

export const IMAGE_NAMESPACE = 'characters/images/v1';
/**
 * The shared OG profile as `sharp` executes it. `mozjpeg` is this encoder's
 * own option; the fingerprint below covers the whole object.
 */
export const OG_PROFILE = Object.freeze({
  format: MANAGED_IMAGE_OG_PROFILE.format,
  input: 'normalized-image',
  width: MANAGED_IMAGE_OG_PROFILE.width,
  fit: MANAGED_IMAGE_OG_PROFILE.fit,
  withoutEnlargement: MANAGED_IMAGE_OG_PROFILE.withoutEnlargement,
  quality: MANAGED_IMAGE_OG_PROFILE.quality,
  mozjpeg: true,
});

export const IMAGE_ASSET_MANIFEST_SCHEMA_VERSION = 6 as const;
export type ImageAssetVariant = 'image' | 'og';

const trimmedNonEmptyStringSchema = z.string()
  .transform((value) => value.trim())
  .pipe(z.string().min(1));
const canonicalTimestampSchema = z.string().refine((value) => {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}, 'Expected a canonical ISO timestamp');
const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/u);
const absoluteHttpUrlSchema = z.url().refine((value) => {
  const protocol = new URL(value).protocol;
  return protocol === 'http:' || protocol === 'https:';
}, 'Expected an absolute HTTP(S) URL');
const concreteVersionSchema = z.custom<ConcreteVersionKey>(
  (value) => REGISTERED_VERSION_KEYS.includes(value as ConcreteVersionKey),
  'Expected a registered Catalog version',
);

const imageAssetVariantRecordSchema = z.strictObject({
  key: trimmedNonEmptyStringSchema,
  url: absoluteHttpUrlSchema,
  outputHash: sha256Schema,
  width: z.number().int().positive().safe(),
  height: z.number().int().positive().safe(),
  bytes: z.number().int().positive().safe(),
});

const imageAssetImageVariantRecordSchema = imageAssetVariantRecordSchema.extend({
  blurDataURL: z.string()
    .max(2_048)
    .regex(/^data:image\/webp;base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u),
});

const imageAssetUsageSchema = z.strictObject({
  version: concreteVersionSchema,
  name: trimmedNonEmptyStringSchema,
  index: z.number().int().nonnegative().safe(),
});

export function usageKey(usage: ImageAssetUsage): string {
  return `${usage.version}\u0000${usage.name}\u0000${usage.index}`;
}

function compareCodeUnits(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * Collation orders usages for people; code units break its ties, because
 * collation equates distinct names (an ignorable `​`, a decomposed
 * accent) that remain distinct usages.
 */
export function compareUsages(left: ImageAssetUsage, right: ImageAssetUsage): number {
  return left.version.localeCompare(right.version)
    || left.name.localeCompare(right.name)
    || compareCodeUnits(left.name, right.name)
    || left.index - right.index;
}

const imageAssetUsagesSchema = z.array(imageAssetUsageSchema)
  .min(1)
  .superRefine((usages, context) => {
    const seen = new Set<string>();
    for (const [index, usage] of usages.entries()) {
      const key = usageKey(usage);
      if (seen.has(key)) {
        context.addIssue({
          code: 'custom',
          path: [index],
          message: 'Image asset usages must be unique',
        });
      }
      seen.add(key);
    }
  })
  .transform((usages) => [...usages].sort(compareUsages));

const imageAssetManifestEntrySchema = z.strictObject({
  sourceUrl: absoluteHttpUrlSchema,
  sourceHash: sha256Schema,
  profileFingerprint: sha256Schema,
  usages: imageAssetUsagesSchema,
  variants: z.strictObject({
    image: imageAssetImageVariantRecordSchema,
    og: imageAssetVariantRecordSchema,
  }),
});

export const imageAssetManifestDataSchema = z.strictObject({
  generatedAt: canonicalTimestampSchema,
  profileFingerprint: sha256Schema,
  entries: z.record(z.string(), imageAssetManifestEntrySchema),
}).superRefine((manifest, context) => {
  const usageSources = new Map<string, string>();
  const ogByImageUrl = new Map<string, string>();
  for (const [entryKey, entry] of Object.entries(manifest.entries)) {
    if (entryKey !== entry.sourceUrl) {
      context.addIssue({
        code: 'custom',
        path: ['entries', entryKey, 'sourceUrl'],
        message: 'Image asset manifest entry key must equal sourceUrl',
      });
    }
    if (entry.profileFingerprint !== manifest.profileFingerprint) {
      context.addIssue({
        code: 'custom',
        path: ['entries', entryKey, 'profileFingerprint'],
        message: 'Image asset entry profile must match the manifest profile',
      });
    }
    for (const usage of entry.usages) {
      const key = usageKey(usage);
      const previousSource = usageSources.get(key);
      if (previousSource) {
        context.addIssue({
          code: 'custom',
          path: ['entries', entryKey, 'usages'],
          message: `Image usage is already assigned to ${previousSource}`,
        });
      }
      usageSources.set(key, entry.sourceUrl);
    }
    if (manifest.profileFingerprint === createImageProfileFingerprint()) {
      const ogIdentity = stableJson(entry.variants.og);
      const existingOgIdentity = ogByImageUrl.get(entry.variants.image.url);
      if (existingOgIdentity && existingOgIdentity !== ogIdentity) {
        context.addIssue({
          code: 'custom',
          path: ['entries', entryKey, 'variants', 'og'],
          message: 'The current image profile requires one OG variant per main image URL',
        });
      }
      ogByImageUrl.set(entry.variants.image.url, ogIdentity);
    }
  }
});

export type ImageAssetVariantRecord = z.infer<typeof imageAssetVariantRecordSchema>;
export type ImageAssetUsage = z.infer<typeof imageAssetUsageSchema>;
export type ImageAssetManifestEntry = z.infer<typeof imageAssetManifestEntrySchema>;
export type ImageAssetManifest = z.infer<typeof imageAssetManifestDataSchema>;
export type ImageAssetManifestEnvelope = SchemaEnvelope<
  typeof IMAGE_ASSET_MANIFEST_SCHEMA_VERSION,
  ImageAssetManifest
>;

const imageAssetManifestCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: IMAGE_ASSET_MANIFEST_SCHEMA_VERSION,
  dataSchema: imageAssetManifestDataSchema,
});

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, nested]) => `${JSON.stringify(key)}:${stableJson(nested)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function createImageProfileFingerprint(): string {
  return createHash('sha256')
    .update(stableJson({
      namespace: IMAGE_NAMESPACE,
      image: LOSSLESS_IMAGE_NORMALIZER_PROFILE,
      lqip: IMAGE_LQIP_PROFILE,
      og: OG_PROFILE,
    }))
    .digest('hex');
}

export function createImageAssetManifest(now: Date = new Date(0)): ImageAssetManifest {
  return imageAssetManifestDataSchema.parse({
    generatedAt: now.toISOString(),
    profileFingerprint: createImageProfileFingerprint(),
    entries: {},
  });
}

export function decodeImageAssetManifest(value: unknown): ImageAssetManifestEnvelope {
  try {
    return imageAssetManifestCodec.decode(value);
  } catch (error) {
    throw new Error(
      `Failed to decode image asset manifest (schemaVersion: ${schemaVersionLabel(value)}).`,
      { cause: error },
    );
  }
}

export function encodeImageAssetManifest(
  manifest: ImageAssetManifest,
): ImageAssetManifestEnvelope {
  return imageAssetManifestCodec.encode(imageAssetManifestDataSchema.parse(manifest));
}

function serializeImageAssetManifest(manifest: ImageAssetManifest): string {
  return `${JSON.stringify(encodeImageAssetManifest(manifest), null, 2)}\n`;
}

export function readImageAssetManifest(
  pathname = catalogDataPath('data', 'catalog', 'image-assets.json'),
): ImageAssetManifest {
  if (!fs.existsSync(pathname)) return createImageAssetManifest();
  return decodeImageAssetManifest(readJson(pathname)).data;
}

export function writeImageAssetManifest(
  manifest: ImageAssetManifest,
  pathname = catalogDataPath('data', 'catalog', 'image-assets.json'),
): void {
  fs.mkdirSync(path.dirname(pathname), { recursive: true });
  fs.writeFileSync(pathname, serializeImageAssetManifest(manifest), 'utf8');
}

function schemaVersionLabel(value: unknown): string {
  if (!value || typeof value !== 'object' || !('schemaVersion' in value)) return 'missing';
  const schemaVersion = value.schemaVersion;
  return typeof schemaVersion === 'number' || typeof schemaVersion === 'string'
    ? String(schemaVersion)
    : 'invalid';
}

function readJson(pathname: string): unknown {
  return JSON.parse(fs.readFileSync(pathname, 'utf8')) as unknown;
}
