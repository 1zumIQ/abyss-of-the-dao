import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import {
  PUBLISHED_VERSION_KEYS,
  REGISTERED_VERSION_KEYS,
  getCatalogVersionRegistration,
  type ConcreteVersionKey,
} from '@daoyuan/catalog/versioning';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';
import cliProgress from 'cli-progress';
import pc from 'picocolors';
import sharp, { type ResizeOptions, type SharpOptions } from 'sharp';
import { z } from 'zod';

import {
  buildCharacterData,
  emptyHistoryImages,
  emptySourceImageOverrides,
  parseVersionedCharacterOverlayMap,
  resolveCharacterOverlaysForVersion,
  type VersionedCharacterOverlayMap,
} from '../build/data-cleaner';
import { loadExtractionConfig } from '../build/extraction-config';
import {
  IMAGE_LQIP_PROFILE,
  LOSSLESS_IMAGE_NORMALIZER_PROFILE,
  inspectStaticImage,
  normalizeStaticWebp,
} from '@daoyuan/catalog-data/image-normalizer';
import {
  isManagedImageProviderUrl,
  resolveImageProviderSource,
} from './image-provider';
import {
  applySourceImageOverrides,
  appendSourceImageHistory,
  discoverSourceImages,
  flattenSourceImages,
  projectSourceImagesToPortraits,
  resolveSourceImageCharacterNames,
  type SourceImageEntry,
} from './portrait-sources';
export type { SourceImageEntry } from './portrait-sources';
import {
  catalogDataPackageRoot,
  catalogDataPath,
} from '@daoyuan/catalog-data/paths';

const execFileAsync = promisify(execFile);

const DEFAULT_BUCKET = 'daoyuan';
const CACHE_CONTROL = 'public, max-age=31536000, immutable';
const IMAGE_NAMESPACE = 'characters/images/v1';
const HASH_PREFIX_LENGTH = 10;
const DEFAULT_OG_WIDTH = 512;
const SOURCE_FETCH_IDLE_TIMEOUT_MS = 45_000;
const OG_PROFILE = Object.freeze({
  format: 'jpeg',
  input: 'normalized-image',
  width: DEFAULT_OG_WIDTH,
  fit: 'inside' as const,
  withoutEnlargement: false,
  quality: 88,
  mozjpeg: true,
});
const SOURCE_DECODE_OPTIONS = Object.freeze({
  animated: true,
  failOn: 'warning' as const,
  limitInputPixels: 40_000_000,
  sequentialRead: true,
}) satisfies SharpOptions;

export const IMAGE_ASSET_MANIFEST_SCHEMA_VERSION = 6 as const;
export const imageAssetVariantSchema = z.enum(['image', 'og']);
export type ImageAssetVariant = z.infer<typeof imageAssetVariantSchema>;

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
const portraitTypeSchema = z.enum(['default', 'female', 'special']);
const manifestVersionSchema = z.object({
  schemaVersion: z.number().int(),
});

export const imageAssetVariantRecordSchema = z.strictObject({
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

export const imageAssetUsageSchema = z.strictObject({
  version: concreteVersionSchema,
  name: trimmedNonEmptyStringSchema,
  index: z.number().int().nonnegative().safe(),
});

function usageKey(usage: ImageAssetUsage): string {
  return `${usage.version}\u0000${usage.name}\u0000${usage.index}`;
}

function compareUsages(left: ImageAssetUsage, right: ImageAssetUsage): number {
  return left.version.localeCompare(right.version)
    || left.name.localeCompare(right.name)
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

const legacyImageAssetUsageSchemaV5 = z.strictObject({
  version: concreteVersionSchema,
  name: trimmedNonEmptyStringSchema,
  portraitType: portraitTypeSchema,
  index: z.number().int().nonnegative().safe(),
});

type LegacyImageAssetUsageV5 = z.infer<typeof legacyImageAssetUsageSchemaV5>;

function legacyUsageKey(usage: LegacyImageAssetUsageV5): string {
  return `${usage.version}\u0000${usage.name}\u0000${usage.portraitType}\u0000${usage.index}`;
}

const legacyImageAssetUsagesSchemaV5 = z.array(legacyImageAssetUsageSchemaV5)
  .min(1)
  .superRefine((usages, context) => {
    const seen = new Set<string>();
    for (const [index, usage] of usages.entries()) {
      const key = legacyUsageKey(usage);
      if (seen.has(key)) {
        context.addIssue({
          code: 'custom',
          path: [index],
          message: 'Image asset usages must be unique',
        });
      }
      seen.add(key);
    }
  });

export const imageAssetManifestEntrySchema = z.strictObject({
  sourceUrl: absoluteHttpUrlSchema,
  sourceHash: sha256Schema,
  profileFingerprint: sha256Schema,
  usages: imageAssetUsagesSchema,
  variants: z.strictObject({
    image: imageAssetImageVariantRecordSchema,
    og: imageAssetVariantRecordSchema,
  }),
});

const legacyImageAssetManifestEntrySchemaV5 = imageAssetManifestEntrySchema.extend({
  usages: legacyImageAssetUsagesSchemaV5,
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

const currentImageAssetManifestSchema = createEnvelopeSchema(
  IMAGE_ASSET_MANIFEST_SCHEMA_VERSION,
  imageAssetManifestDataSchema,
);

const legacyImageAssetManifestDataSchemaV5 = z.strictObject({
  generatedAt: canonicalTimestampSchema,
  profileFingerprint: sha256Schema,
  entries: z.record(z.string(), legacyImageAssetManifestEntrySchemaV5),
});

const legacyImageAssetManifestSchemaV5 = createEnvelopeSchema(
  5,
  legacyImageAssetManifestDataSchemaV5,
);

export type ImageAssetVariantRecord = z.infer<typeof imageAssetVariantRecordSchema>;
export type ImageAssetImageVariantRecord = z.infer<typeof imageAssetImageVariantRecordSchema>;
export type ImageAssetUsage = z.infer<typeof imageAssetUsageSchema>;
export type ImageAssetManifestEntry = z.infer<typeof imageAssetManifestEntrySchema>;
export type ImageAssetManifest = z.infer<typeof imageAssetManifestDataSchema>;
export type ImageAssetManifestEnvelope = SchemaEnvelope<
  typeof IMAGE_ASSET_MANIFEST_SCHEMA_VERSION,
  ImageAssetManifest
>;

function migrateImageAssetManifestV5(
  legacy: z.infer<typeof legacyImageAssetManifestDataSchemaV5>,
): ImageAssetManifest {
  const order = new Map<string, number>();
  const usages = Object.values(legacy.entries)
    .flatMap((entry) => entry.usages)
    .sort((left, right) => (
      left.version.localeCompare(right.version)
      || left.name.localeCompare(right.name)
      || ['default', 'female', 'special'].indexOf(left.portraitType)
        - ['default', 'female', 'special'].indexOf(right.portraitType)
      || left.index - right.index
    ));
  let previousOwner = '';
  let nextIndex = 0;
  for (const usage of usages) {
    const owner = `${usage.version}\u0000${usage.name}`;
    if (owner !== previousOwner) {
      previousOwner = owner;
      nextIndex = 0;
    }
    order.set(legacyUsageKey(usage), nextIndex);
    nextIndex += 1;
  }
  return imageAssetManifestDataSchema.parse({
    ...legacy,
    entries: Object.fromEntries(Object.entries(legacy.entries).map(([sourceUrl, entry]) => [
      sourceUrl,
      {
        ...entry,
        usages: entry.usages.map((usage) => {
          const index = order.get(legacyUsageKey(usage));
          if (index === undefined) {
            throw new Error(`Cannot migrate image usage: ${legacyUsageKey(usage)}`);
          }
          return { version: usage.version, name: usage.name, index };
        }),
      },
    ])),
  });
}

export const imageAssetManifestCodec = createVersionedEnvelopeCodec({
  schemaVersion: IMAGE_ASSET_MANIFEST_SCHEMA_VERSION,
  dataSchema: imageAssetManifestDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    legacyImageAssetManifestSchemaV5,
    currentImageAssetManifestSchema,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 5
    ? migrateImageAssetManifestV5(persisted.data)
    : persisted.data,
});

export interface ImageAssetUpload {
  key: string;
  bytes: Buffer;
  contentType: 'image/webp' | 'image/jpeg';
  cacheControl: typeof CACHE_CONTROL;
}

export interface ImageVariantOutput {
  bytes: Buffer;
  info: {
    format: string;
    width: number;
    height: number;
    size: number;
  };
}

export interface ImageVariantOutputs {
  image: ImageVariantOutput & { blurDataURL: string };
  og: ImageVariantOutput;
}

export interface TransformImageVariantOptions {
  og?: {
    width?: number;
    kernel?: ResizeOptions['kernel'];
  };
}

export interface SyncImageAssetsOptions {
  entries: SourceImageEntry[];
  manifest: ImageAssetManifest;
  bucket?: string;
  cdnBaseUrl?: string;
  force?: boolean;
  dryRun?: boolean;
  verifyContent?: boolean;
  now?: () => Date;
  fetchImage?: (sourceUrl: string) => Promise<Buffer>;
  checkExistingObject?: (url: string) => Promise<boolean>;
  fetchExistingObject?: (url: string) => Promise<Buffer | undefined>;
  uploadObject?: (upload: ImageAssetUpload) => Promise<void>;
  silent?: boolean;
}

export interface UniqueSourceEntry {
  sourceUrl: string;
  usages: ImageAssetUsage[];
  representativeName: string;
}

function hashBuffer(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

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

/** Compatibility name retained for callers that only need the current profile identity. */
export function createVariantConfigFingerprint(): string {
  return createImageProfileFingerprint();
}

export function createImageAssetManifest(now: Date = new Date(0)): ImageAssetManifest {
  return imageAssetManifestDataSchema.parse({
    generatedAt: now.toISOString(),
    profileFingerprint: createImageProfileFingerprint(),
    entries: {},
  });
}

export function selectHashPrefix(fullHash: string): string {
  if (!/^[a-f0-9]{64}$/u.test(fullHash)) {
    throw new Error('Image output hash must be a lowercase SHA-256 digest');
  }
  return fullHash.slice(0, HASH_PREFIX_LENGTH);
}

export function buildImageAssetKey({
  name,
  variant,
  outputHash,
}: {
  name: string;
  variant: ImageAssetVariant;
  outputHash: string;
}): string {
  const extension = variant === 'image' ? 'webp' : 'jpg';
  return `${IMAGE_NAMESPACE}/${name}.${variant}.${selectHashPrefix(outputHash)}.${extension}`;
}

export function buildImageAssetUrl(cdnBaseUrl: string, key: string): string {
  const base = cdnBaseUrl.replace(/\/+$/u, '');
  const encodedKey = key.split('/').map((segment) => encodeURIComponent(segment)).join('/');
  return `${base}/${encodedKey}`;
}

export async function transformImageVariants(
  source: Buffer,
  options: TransformImageVariantOptions = {},
): Promise<ImageVariantOutputs> {
  const metadata = await inspectStaticImage(source, SOURCE_DECODE_OPTIONS);
  if (
    !metadata.width
    || !metadata.height
    || !Number.isSafeInteger(metadata.width)
    || !Number.isSafeInteger(metadata.height)
  ) {
    throw new Error('Unable to read source image dimensions');
  }
  if ((metadata.pages ?? 1) !== 1) {
    throw new Error('Animated source images are not supported');
  }

  const image = await normalizeStaticWebp(
    source,
    LOSSLESS_IMAGE_NORMALIZER_PROFILE,
    SOURCE_DECODE_OPTIONS,
  );
  const ogResult = await sharp(image.bytes, SOURCE_DECODE_OPTIONS)
    .resize({
      width: options.og?.width ?? OG_PROFILE.width,
      fit: OG_PROFILE.fit,
      withoutEnlargement: OG_PROFILE.withoutEnlargement,
      kernel: options.og?.kernel,
    })
    .jpeg({
      quality: OG_PROFILE.quality,
      mozjpeg: OG_PROFILE.mozjpeg,
    })
    .toBuffer({ resolveWithObject: true });

  return {
    image: {
      bytes: image.bytes,
      blurDataURL: image.metadata.blurDataURL,
      info: {
        format: 'webp',
        width: image.metadata.width,
        height: image.metadata.height,
        size: image.metadata.byteLength,
      },
    },
    og: {
      bytes: ogResult.data,
      info: {
        format: ogResult.info.format,
        width: ogResult.info.width,
        height: ogResult.info.height,
        size: ogResult.info.size,
      },
    },
  };
}

function isVariantRecordNamedFor(
  record: ImageAssetVariantRecord | undefined,
  representativeName: string,
  variant: ImageAssetVariant,
): record is ImageAssetVariantRecord {
  return Boolean(
    record
    && record.key === buildImageAssetKey({
      name: representativeName,
      variant,
      outputHash: record.outputHash,
    }),
  );
}

function hasReusableManifestEntry(
  sourceUrl: string,
  existing: ImageAssetManifestEntry | undefined,
  profileFingerprint: string,
  representativeName: string,
): existing is ImageAssetManifestEntry {
  return Boolean(
    existing
    && existing.sourceUrl === sourceUrl
    && existing.sourceHash
    && existing.profileFingerprint === profileFingerprint
    && existing.variants.image.blurDataURL
    && isVariantRecordNamedFor(existing.variants.image, representativeName, 'image')
    && isVariantRecordNamedFor(existing.variants.og, representativeName, 'og'),
  );
}

async function withRetry<T>(
  operation: () => Promise<T>,
  contextName: string,
  retries = 3,
  delayMs = 1_000,
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (error) {
      attempt += 1;
      if (attempt > retries) throw error;
      const delay = delayMs * (2 ** (attempt - 1));
      const totalDelay = delay + Math.random() * 0.2 * delay;
      console.warn(pc.yellow(
        `\n⚠ [Retry ${attempt}/${retries}] ${contextName}; retrying in ${
          Math.round(totalDelay)
        }ms: ${error instanceof Error ? error.message : String(error)}`,
      ));
      await new Promise((resolve) => setTimeout(resolve, totalDelay));
    }
  }
}

async function defaultFetchImage(sourceUrl: string): Promise<Buffer> {
  return withRetry(async () => {
    const controller = new AbortController();
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    const resetIdleTimer = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        controller.abort(new Error(
          `Source image response was idle for ${SOURCE_FETCH_IDLE_TIMEOUT_MS}ms`,
        ));
      }, SOURCE_FETCH_IDLE_TIMEOUT_MS);
    };
    resetIdleTimer();
    const fetchWithTimeout = (
      url: URL | string,
      init: Omit<RequestInit, 'signal'> = {},
    ) => fetch(url, {
      ...init,
      signal: controller.signal,
    });
    try {
      const resolvedSource = await resolveImageProviderSource(sourceUrl, {
        readText: async (url) => {
          const response = await fetchWithTimeout(url);
          if (!response.ok) {
            throw new Error(
              `Failed to resolve ${sourceUrl} through ${url.href}: ${
                response.status
              } ${response.statusText}`,
            );
          }
          const html = await response.text();
          resetIdleTimer();
          return html;
        },
      });
      const response = await fetchWithTimeout(resolvedSource.url, {
        redirect: resolvedSource.sourceKind === 'managed' ? 'error' : 'follow',
      });
      if (!response.ok) {
        throw new Error(
          `Failed to download ${sourceUrl} from ${resolvedSource.url.href}: ${
            response.status
          } ${response.statusText}`,
        );
      }
      if (!response.body) {
        throw new Error(
          `Failed to download ${sourceUrl} from ${
            resolvedSource.url.href
          }: empty response body`,
        );
      }

      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        resetIdleTimer();
      }
      return Buffer.concat(chunks);
    } finally {
      clearTimeout(idleTimer);
    }
  }, `Failed to fetch ${sourceUrl}`);
}

async function defaultCheckExistingObject(url: string): Promise<boolean> {
  return withRetry(async () => {
    const response = await fetch(url, {
      method: 'HEAD',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 404) return false;
    if (!response.ok) {
      throw new Error(`Failed to inspect ${url}: ${response.status} ${response.statusText}`);
    }
    return true;
  }, `Failed to inspect existing R2 object ${url}`);
}

async function defaultFetchExistingObject(url: string): Promise<Buffer | undefined> {
  return withRetry(async () => {
    const head = await fetch(url, {
      method: 'HEAD',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    if (head.status === 404) return undefined;
    if (!head.ok) {
      throw new Error(`Failed to inspect ${url}: ${head.status} ${head.statusText}`);
    }

    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) {
      throw new Error(`Failed to verify ${url}: ${response.status} ${response.statusText}`);
    }
    return Buffer.from(await response.arrayBuffer());
  }, `Failed to inspect existing R2 object ${url}`);
}

async function defaultUploadObject(bucket: string, upload: ImageAssetUpload): Promise<void> {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-r2-image-'));
  const temporaryPath = path.join(temporaryDirectory, path.basename(upload.key));
  try {
    fs.writeFileSync(temporaryPath, upload.bytes);
    await withRetry(async () => {
      await execFileAsync('pnpm', [
        'exec',
        'wrangler',
        'r2',
        'object',
        'put',
        `${bucket}/${upload.key}`,
        '--file',
        temporaryPath,
        '--content-type',
        upload.contentType,
        '--cache-control',
        upload.cacheControl,
        '--remote',
      ], { cwd: catalogDataPackageRoot });
    }, `Failed to upload ${upload.key}`);
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.floor(Math.log(bytes) / Math.log(1_024));
  return `${Number((bytes / (1_024 ** index)).toFixed(2))} ${units[index]}`;
}

function hasUsage(usages: readonly ImageAssetUsage[], usage: ImageAssetUsage): boolean {
  const key = usageKey(usage);
  return usages.some((item) => usageKey(item) === key);
}

function mergeUsages(
  left: readonly ImageAssetUsage[],
  right: readonly ImageAssetUsage[],
): ImageAssetUsage[] {
  const merged = [...left];
  for (const usage of right) {
    if (!hasUsage(merged, usage)) merged.push(usage);
  }
  return merged.sort(compareUsages);
}

export function selectImageRepresentativeName(
  usages: readonly ImageAssetUsage[],
  publishedVersions: readonly ConcreteVersionKey[] = PUBLISHED_VERSION_KEYS,
): string {
  const published = new Set<ConcreteVersionKey>(publishedVersions);
  const publishedNames = usages
    .filter((usage) => published.has(usage.version))
    .map((usage) => usage.name);
  const names = publishedNames.length > 0 ? publishedNames : usages.map((usage) => usage.name);
  return [...new Set(names)].sort((left, right) => left.localeCompare(right))[0] ?? 'unknown';
}

export function groupEntriesBySourceUrl(entries: SourceImageEntry[]): UniqueSourceEntry[] {
  const usageSources = new Map<string, string>();
  const groups = new Map<string, ImageAssetUsage[]>();

  for (const entry of entries) {
    const sourceUrl = entry.sourceUrl.trim();
    const usage: ImageAssetUsage = {
      version: entry.version,
      name: entry.name,
      index: entry.index,
    };
    const key = usageKey(usage);
    const previousSource = usageSources.get(key);
    if (previousSource && previousSource !== sourceUrl) {
      throw new Error(`Image usage resolves to multiple source URLs: ${key}`);
    }
    usageSources.set(key, sourceUrl);

    const usages = groups.get(sourceUrl) ?? [];
    if (!hasUsage(usages, usage)) usages.push(usage);
    groups.set(sourceUrl, usages);
  }

  return [...groups.entries()]
    .map(([sourceUrl, usages]) => {
      usages.sort(compareUsages);
      return {
        sourceUrl,
        usages,
        representativeName: selectImageRepresentativeName(usages),
      };
    })
    .sort((left, right) => left.sourceUrl.localeCompare(right.sourceUrl));
}

function reserveManifestKeys(manifest: ImageAssetManifest): Map<string, string> {
  const keys = new Map<string, string>();
  for (const entry of Object.values(manifest.entries)) {
    for (const record of Object.values(entry.variants)) {
      const existingHash = keys.get(record.key);
      if (existingHash && existingHash !== record.outputHash) {
        throw new Error(`Manifest key collision: ${record.key}`);
      }
      keys.set(record.key, record.outputHash);
    }
  }
  return keys;
}

function reserveOutputKey(
  keys: Map<string, string>,
  key: string,
  outputHash: string,
): boolean {
  const existingHash = keys.get(key);
  if (existingHash && existingHash !== outputHash) {
    throw new Error(
      `10-character image hash collision for ${key}: ${existingHash} != ${outputHash}`,
    );
  }
  if (existingHash === outputHash) return false;
  keys.set(key, outputHash);
  return true;
}

function pruneSyncedUsages(
  manifest: ImageAssetManifest,
  syncedVersions: ReadonlySet<ConcreteVersionKey>,
): Record<string, ImageAssetManifestEntry> {
  const entries: Record<string, ImageAssetManifestEntry> = {};
  for (const [sourceUrl, entry] of Object.entries(manifest.entries)) {
    const usages = entry.usages.filter((usage) => !syncedVersions.has(usage.version));
    if (usages.length > 0) {
      entries[sourceUrl] = { ...entry, usages };
    }
  }
  return entries;
}

function allRegisteredVersionsAreSynced(
  syncedVersions: ReadonlySet<ConcreteVersionKey>,
): boolean {
  return REGISTERED_VERSION_KEYS.every((version) => syncedVersions.has(version));
}

export async function syncImageAssets({
  entries,
  manifest,
  bucket = DEFAULT_BUCKET,
  cdnBaseUrl,
  force = false,
  dryRun = false,
  verifyContent = false,
  now = () => new Date(),
  fetchImage = defaultFetchImage,
  checkExistingObject = defaultCheckExistingObject,
  fetchExistingObject = defaultFetchExistingObject,
  uploadObject = (upload) => defaultUploadObject(bucket, upload),
  silent = process.env.NODE_ENV === 'test',
}: SyncImageAssetsOptions): Promise<ImageAssetManifest> {
  const resolvedCdnBaseUrl = cdnBaseUrl ?? readAssetOrigin(process.env);
  const parsedManifest = imageAssetManifestDataSchema.parse(manifest);
  const profileFingerprint = createImageProfileFingerprint();
  const syncedVersions = new Set(entries.map((entry) => entry.version));
  if (
    parsedManifest.profileFingerprint !== profileFingerprint
    && !allRegisteredVersionsAreSynced(syncedVersions)
  ) {
    throw new Error('The image profile changed; sync all registered versions together');
  }

  const groupedEntries = groupEntriesBySourceUrl(entries).map((entry) => {
    const retainedUsages = parsedManifest.entries[entry.sourceUrl]?.usages.filter(
      (usage) => !syncedVersions.has(usage.version),
    ) ?? [];
    const usages = mergeUsages(retainedUsages, entry.usages);
    return {
      ...entry,
      usages,
      representativeName: selectImageRepresentativeName(usages),
    };
  });
  const nextEntries = pruneSyncedUsages(parsedManifest, syncedVersions);
  const manifestUsesCurrentProfile = parsedManifest.profileFingerprint === profileFingerprint;
  const reservedKeys = manifestUsesCurrentProfile && !force
    ? reserveManifestKeys(parsedManifest)
    : new Map<string, string>();
  const variantsByMainImageUrl = new Map<string, ImageAssetManifestEntry>();
  if (manifestUsesCurrentProfile) {
    for (const manifestEntry of Object.values(parsedManifest.entries)) {
      variantsByMainImageUrl.set(manifestEntry.variants.image.url, manifestEntry);
    }
  }
  const existenceChecks = new Map<string, Promise<boolean>>();
  const contentChecks = new Map<string, Promise<Buffer | undefined>>();
  const checkObject = (url: string): Promise<boolean> => {
    const existingCheck = existenceChecks.get(url);
    if (existingCheck) return existingCheck;
    const check = checkExistingObject(url);
    existenceChecks.set(url, check);
    return check;
  };
  const fetchObject = (url: string): Promise<Buffer | undefined> => {
    const existingFetch = contentChecks.get(url);
    if (existingFetch) return existingFetch;
    const objectFetch = fetchExistingObject(url);
    contentChecks.set(url, objectFetch);
    return objectFetch;
  };
  const failures: string[] = [];
  let uploadedCount = 0;
  let plannedUploadCount = 0;
  let skippedCount = 0;
  const startedAt = Date.now();

  let multibar: cliProgress.MultiBar | undefined;
  let bar: cliProgress.SingleBar | undefined;
  if (!silent && process.stdout.isTTY) {
    multibar = new cliProgress.MultiBar({
      clearOnComplete: false,
      hideCursor: true,
      format: `${pc.cyan('{bar}')} | {percentage}% | {value}/{total} | {status}`,
      barCompleteChar: '\u2588',
      barIncompleteChar: '\u2591',
    }, cliProgress.Presets.shades_grey);
    bar = multibar.create(groupedEntries.length, 0, { status: 'Initializing...' });
  }

  const log = (message: string) => {
    if (multibar) {
      multibar.log(message);
    } else if (!silent) {
      console.log(message.trim());
    }
  };

  const reuseExistingObject = async (
    key: string,
    url: string,
    outputHash: string,
  ): Promise<boolean> => {
    const existingBytes = await fetchObject(url);
    if (!existingBytes) return false;
    const existingHash = hashBuffer(existingBytes);
    if (existingHash !== outputHash) {
      throw new Error(
        `Existing immutable R2 object hash mismatch for ${key}: ${
          existingHash
        } != ${outputHash}`,
      );
    }
    return true;
  };

  const validateManagedReuse = async ({
    sourceUrl,
    sourceHash,
    variants,
  }: Pick<ImageAssetManifestEntry, 'sourceUrl' | 'sourceHash' | 'variants'>): Promise<{
    reusable: boolean;
    missingVariantKeys: string[];
  }> => {
    const assetsByUrl = new Map<string, {
      expectedHash: string;
      isSource: boolean;
      variantKeys: string[];
    }>();
    const addAsset = ({
      url,
      expectedHash,
      isSource = false,
      variantKey,
    }: {
      url: string;
      expectedHash: string;
      isSource?: boolean;
      variantKey?: string;
    }) => {
      const existingAsset = assetsByUrl.get(url);
      if (existingAsset && existingAsset.expectedHash !== expectedHash) {
        throw new Error(
          `Managed CDN URL has conflicting expected hashes: ${url}`,
        );
      }
      const asset = existingAsset ?? {
        expectedHash,
        isSource: false,
        variantKeys: [],
      };
      asset.isSource ||= isSource;
      if (variantKey && !asset.variantKeys.includes(variantKey)) {
        asset.variantKeys.push(variantKey);
      }
      assetsByUrl.set(url, asset);
    };

    addAsset({ url: sourceUrl, expectedHash: sourceHash, isSource: true });
    addAsset({
      url: variants.image.url,
      expectedHash: variants.image.outputHash,
      variantKey: variants.image.key,
    });
    addAsset({
      url: variants.og.url,
      expectedHash: variants.og.outputHash,
      variantKey: variants.og.key,
    });

    const missingVariantKeys: string[] = [];
    let sourceChanged = false;
    for (const [url, asset] of assetsByUrl) {
      if (verifyContent) {
        const bytes = await fetchObject(url);
        if (!bytes) {
          if (asset.isSource) {
            throw new Error(`Managed CDN source is missing: ${url}`);
          }
          missingVariantKeys.push(...asset.variantKeys);
          continue;
        }
        const actualHash = hashBuffer(bytes);
        if (actualHash !== asset.expectedHash) {
          if (asset.isSource && asset.variantKeys.length === 0) {
            sourceChanged = true;
            continue;
          }
          throw new Error(
            `Managed immutable asset hash mismatch for ${url}: ${
              actualHash
            } != ${asset.expectedHash}`,
          );
        }
        continue;
      }

      if (!await checkObject(url)) {
        if (asset.isSource) {
          throw new Error(`Managed CDN source is missing: ${url}`);
        }
        missingVariantKeys.push(...asset.variantKeys);
      }
    }

    return {
      reusable: !sourceChanged && missingVariantKeys.length === 0,
      missingVariantKeys,
    };
  };

  let activeIndex = 0;
  const processEntry = async (entry: UniqueSourceEntry): Promise<void> => {
    const existing = parsedManifest.entries[entry.sourceUrl];
    const managedSource = isManagedImageProviderUrl(entry.sourceUrl);
    const displayName = `${IMAGE_NAMESPACE}/${entry.representativeName}`;
    try {
      if (managedSource && !force) {
        const existingMatch = hasReusableManifestEntry(
          entry.sourceUrl,
          existing,
          profileFingerprint,
          entry.representativeName,
        )
          ? existing
          : undefined;
        const directVariantMatch = variantsByMainImageUrl.get(entry.sourceUrl);
        const reuseMatch = existingMatch ?? directVariantMatch;
        if (reuseMatch) {
          const sourceHash = directVariantMatch === reuseMatch && !existingMatch
            ? reuseMatch.variants.image.outputHash
            : reuseMatch.sourceHash;
          const validation = await validateManagedReuse({
            sourceUrl: entry.sourceUrl,
            sourceHash,
            variants: reuseMatch.variants,
          });
          if (validation.reusable) {
            nextEntries[entry.sourceUrl] = {
              sourceUrl: entry.sourceUrl,
              sourceHash,
              profileFingerprint,
              usages: entry.usages,
              variants: reuseMatch.variants,
            };
            skippedCount += 1;
            log(`${pc.gray(`✔ [Skipped] ${displayName} (managed asset match)`)}\n`);
            return;
          }
          for (const missingKey of validation.missingVariantKeys) {
            reservedKeys.delete(missingKey);
          }
          if (
            entry.sourceUrl === reuseMatch.variants.image.url
            && validation.missingVariantKeys.length === 1
            && validation.missingVariantKeys[0] === reuseMatch.variants.og.key
          ) {
            const source = await fetchImage(entry.sourceUrl);
            const sourceHash = hashBuffer(source);
            if (sourceHash !== reuseMatch.variants.image.outputHash) {
              throw new Error(
                `Managed main image hash mismatch for ${entry.sourceUrl}: ${
                  sourceHash
                } != ${reuseMatch.variants.image.outputHash}`,
              );
            }
            const outputs = await transformImageVariants(source);
            const imageOutputHash = hashBuffer(outputs.image.bytes);
            const ogOutputHash = hashBuffer(outputs.og.bytes);
            if (
              imageOutputHash !== reuseMatch.variants.image.outputHash
              || ogOutputHash !== reuseMatch.variants.og.outputHash
            ) {
              throw new Error(
                `Managed OG regeneration did not reproduce the current image profile for ${
                  entry.sourceUrl
                }`,
              );
            }
            const shouldUploadOg = !await reuseExistingObject(
              reuseMatch.variants.og.key,
              reuseMatch.variants.og.url,
              reuseMatch.variants.og.outputHash,
            );
            if (!dryRun && shouldUploadOg) {
              await uploadObject({
                key: reuseMatch.variants.og.key,
                bytes: outputs.og.bytes,
                contentType: 'image/jpeg',
                cacheControl: CACHE_CONTROL,
              });
            }
            if (dryRun) {
              plannedUploadCount += Number(shouldUploadOg);
            } else {
              uploadedCount += Number(shouldUploadOg);
            }
            nextEntries[entry.sourceUrl] = {
              sourceUrl: entry.sourceUrl,
              sourceHash,
              profileFingerprint,
              usages: entry.usages,
              variants: reuseMatch.variants,
            };
            log(dryRun
              ? `${pc.yellow(`⚠ [Dry Run] ${displayName} (repair managed OG)`)}\n`
              : `${pc.green(`↑ [Processed] ${displayName} (repaired managed OG)`)}\n`);
            return;
          }
        }
      }

      if (
        !managedSource
        && !force
        && !verifyContent
        && hasReusableManifestEntry(
          entry.sourceUrl,
          existing,
          profileFingerprint,
          entry.representativeName,
        )
      ) {
        nextEntries[entry.sourceUrl] = { ...existing, usages: entry.usages };
        skippedCount += 1;
        log(`${pc.gray(`✔ [Skipped] ${displayName} (manifest match)`)}\n`);
        return;
      }

      const source = await fetchImage(entry.sourceUrl);
      const sourceHash = hashBuffer(source);
      if (
        !managedSource
        && !force
        && verifyContent
        && existing?.sourceHash === sourceHash
        && hasReusableManifestEntry(
          entry.sourceUrl,
          existing,
          profileFingerprint,
          entry.representativeName,
        )
      ) {
        nextEntries[entry.sourceUrl] = { ...existing, usages: entry.usages };
        skippedCount += 1;
        log(`${pc.gray(`✔ [Skipped] ${displayName} (content match)`)}\n`);
        return;
      }

      const outputs = await transformImageVariants(source);
      const imageOutputHash = hashBuffer(outputs.image.bytes);
      const ogOutputHash = hashBuffer(outputs.og.bytes);
      const imageKey = buildImageAssetKey({
        name: entry.representativeName,
        variant: 'image',
        outputHash: imageOutputHash,
      });
      const ogKey = buildImageAssetKey({
        name: entry.representativeName,
        variant: 'og',
        outputHash: ogOutputHash,
      });
      const imageUrl = buildImageAssetUrl(resolvedCdnBaseUrl, imageKey);
      const ogUrl = buildImageAssetUrl(resolvedCdnBaseUrl, ogKey);
      let shouldUploadImage = reserveOutputKey(reservedKeys, imageKey, imageOutputHash);
      let shouldUploadOg = reserveOutputKey(reservedKeys, ogKey, ogOutputHash);
      let imageKnownMissing = false;
      let ogKnownMissing = false;

      if (managedSource && !shouldUploadImage) {
        const imageExists = verifyContent
          ? await reuseExistingObject(imageKey, imageUrl, imageOutputHash)
          : await checkObject(imageUrl);
        if (!imageExists) {
          shouldUploadImage = true;
          imageKnownMissing = true;
        }
      }
      if (managedSource && !shouldUploadOg) {
        const ogExists = verifyContent
          ? await reuseExistingObject(ogKey, ogUrl, ogOutputHash)
          : await checkObject(ogUrl);
        if (!ogExists) {
          shouldUploadOg = true;
          ogKnownMissing = true;
        }
      }

      if (shouldUploadImage && !imageKnownMissing) {
        shouldUploadImage = !await reuseExistingObject(
          imageKey,
          imageUrl,
          imageOutputHash,
        );
      }
      if (shouldUploadOg && !ogKnownMissing) {
        shouldUploadOg = !await reuseExistingObject(ogKey, ogUrl, ogOutputHash);
      }
      if (!dryRun && shouldUploadImage) {
        await uploadObject({
          key: imageKey,
          bytes: outputs.image.bytes,
          contentType: 'image/webp',
          cacheControl: CACHE_CONTROL,
        });
      }
      if (!dryRun && shouldUploadOg) {
        await uploadObject({
          key: ogKey,
          bytes: outputs.og.bytes,
          contentType: 'image/jpeg',
          cacheControl: CACHE_CONTROL,
        });
      }

      nextEntries[entry.sourceUrl] = {
        sourceUrl: entry.sourceUrl,
        sourceHash,
        profileFingerprint,
        usages: entry.usages,
        variants: {
          image: {
            key: imageKey,
            url: imageUrl,
            outputHash: imageOutputHash,
            width: outputs.image.info.width,
            height: outputs.image.info.height,
            bytes: outputs.image.info.size,
            blurDataURL: outputs.image.blurDataURL,
          },
          og: {
            key: ogKey,
            url: ogUrl,
            outputHash: ogOutputHash,
            width: outputs.og.info.width,
            height: outputs.og.info.height,
            bytes: outputs.og.info.size,
          },
        },
      };
      const pendingUploadCount = Number(shouldUploadImage) + Number(shouldUploadOg);
      if (dryRun) {
        plannedUploadCount += pendingUploadCount;
      } else {
        uploadedCount += pendingUploadCount;
      }
      const totalBytes = outputs.image.info.size + outputs.og.info.size;
      log(dryRun
        ? `${pc.yellow(`⚠ [Dry Run] ${displayName} (${formatBytes(totalBytes)})`)}\n`
        : `${pc.green(`↑ [Processed] ${displayName} (${formatBytes(totalBytes)})`)}\n`);
    } catch (error) {
      failures.push(
        `${entry.representativeName}: ${error instanceof Error ? error.message : String(error)}`,
      );
      log(`${pc.red(`✗ [Failed] ${displayName}`)}\n`);
    } finally {
      bar?.increment(1, { status: `Syncing: ${entry.representativeName}` });
    }
  };

  const workers = Array.from({ length: 4 }, async () => {
    while (activeIndex < groupedEntries.length) {
      const currentIndex = activeIndex;
      activeIndex += 1;
      const entry = groupedEntries[currentIndex];
      if (entry) await processEntry(entry);
    }
  });
  await Promise.all(workers);
  bar?.update(groupedEntries.length, { status: 'Done!' });
  multibar?.stop();

  if (!silent) {
    console.log(
      `[sync:images:r2] ${groupedEntries.length} sources, ${
        dryRun
          ? `${plannedUploadCount} objects would upload`
          : `${uploadedCount} objects uploaded`
      }, `
      + `${skippedCount} sources skipped, ${((Date.now() - startedAt) / 1_000).toFixed(1)}s`,
    );
  }
  if (failures.length > 0) {
    throw new Error(`Failed to sync ${failures.length} image asset(s):\n${failures.join('\n')}`);
  }

  return imageAssetManifestDataSchema.parse({
    generatedAt: now().toISOString(),
    profileFingerprint,
    entries: Object.fromEntries(
      Object.entries(nextEntries).sort(([left], [right]) => left.localeCompare(right)),
    ),
  });
}

function readAssetOrigin(
  env: Readonly<Record<string, string | undefined>>,
): string {
  const configured = env.DAOYUAN_ASSET_ORIGIN?.trim();
  if (configured) return configured;
  if (env.NODE_ENV === 'test') return 'https://assets.daoyuan.invalid';
  throw new Error('DAOYUAN_ASSET_ORIGIN is required for image synchronization');
}

function sourcePathForVersion(version: ConcreteVersionKey): string {
  const { sourceFile } = getCatalogVersionRegistration(version);
  return catalogDataPath('data', 'catalog', 'versions', version, sourceFile);
}

function imagesPathForVersion(version: ConcreteVersionKey): string {
  return catalogDataPath('data', 'catalog', 'versions', version, 'images.json');
}

function readJson(pathname: string): unknown {
  return JSON.parse(fs.readFileSync(pathname, 'utf8')) as unknown;
}

function readOptionalVersionedCharacterOverlay(
  pathname = catalogDataPath('data', 'catalog', 'character-overrides.json'),
): VersionedCharacterOverlayMap {
  if (!fs.existsSync(pathname)) {
    return {
      all: {},
      versions: {},
      sourceImages: emptySourceImageOverrides(),
      historyImages: emptyHistoryImages(),
      textReplacements: {},
    };
  }
  return parseVersionedCharacterOverlayMap(
    readJson(pathname),
    path.relative(catalogDataPackageRoot, pathname),
  );
}

export function readSourceImageEntries(
  versions: readonly ConcreteVersionKey[] = REGISTERED_VERSION_KEYS,
): SourceImageEntry[] {
  const manualOverlays = readOptionalVersionedCharacterOverlay();
  return versions.flatMap((version) => {
    const sourcePath = sourcePathForVersion(version);
    const imagesPath = imagesPathForVersion(version);
    const source = readJson(sourcePath);
    const extractionConfig = loadExtractionConfig(version);
    const discoveredImages = discoverSourceImages({
      imageDiscovery: extractionConfig.imageDiscovery,
      source,
      sourceLabel: path.relative(catalogDataPackageRoot, sourcePath),
      ...(extractionConfig.imageDiscovery === 'images-json'
        ? {
            imagesJson: readJson(imagesPath),
            imagesLabel: path.relative(catalogDataPackageRoot, imagesPath),
          }
        : {}),
    });
    const images = appendSourceImageHistory(
      applySourceImageOverrides(
        discoveredImages,
        manualOverlays.sourceImages[version],
      ),
      manualOverlays.historyImages[version],
    );
    const characters = buildCharacterData(
      source,
      projectSourceImagesToPortraits(images),
      new Date(0),
      resolveCharacterOverlaysForVersion({}, manualOverlays, version),
      version,
      manualOverlays.textReplacements,
      extractionConfig,
    ).characters;
    return flattenSourceImages(
      version,
      resolveSourceImageCharacterNames(
        images,
        characters,
        `${version} source images`,
      ),
    );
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

export function decodeImageAssetManifestJson(source: string): ImageAssetManifestEnvelope {
  let value: unknown;
  try {
    value = JSON.parse(source) as unknown;
  } catch (error) {
    throw new Error(
      'Failed to decode image asset manifest (schemaVersion: unreadable).',
      { cause: error },
    );
  }
  return decodeImageAssetManifest(value);
}

export function decodeImageAssetManifestForSync(
  value: unknown,
  rebuildAllVersions: boolean,
): ImageAssetManifest {
  const version = manifestVersionSchema.safeParse(value);
  if (
    rebuildAllVersions
    && version.success
    && version.data.schemaVersion < IMAGE_ASSET_MANIFEST_SCHEMA_VERSION
  ) {
    return createImageAssetManifest();
  }
  return decodeImageAssetManifest(value).data;
}

export function encodeImageAssetManifest(
  manifest: ImageAssetManifest,
): ImageAssetManifestEnvelope {
  return imageAssetManifestCodec.encode(imageAssetManifestDataSchema.parse(manifest));
}

export function serializeImageAssetManifest(manifest: ImageAssetManifest): string {
  return `${JSON.stringify(encodeImageAssetManifest(manifest), null, 2)}\n`;
}

export function readImageAssetManifest(
  pathname = catalogDataPath('data', 'catalog', 'image-assets.json'),
): ImageAssetManifest {
  if (!fs.existsSync(pathname)) return createImageAssetManifest();
  return decodeImageAssetManifest(readJson(pathname)).data;
}

export function readImageAssetManifestForSync(
  pathname: string,
  rebuildAllVersions: boolean,
): ImageAssetManifest {
  if (!fs.existsSync(pathname)) return createImageAssetManifest();
  return decodeImageAssetManifestForSync(readJson(pathname), rebuildAllVersions);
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

export function printHelp(): void {
  console.log(`
${pc.bold('Usage:')}
  pnpm sync:images:r2 [options]

${pc.bold('Options:')}
  --all                   Sync all registered versions (${REGISTERED_VERSION_KEYS.join(', ')})
  --version, --versions   Sync comma-separated versions (for example: --version v53)
  --force                 Re-download and re-normalize matched sources
  --dry-run               Inspect targets without uploading or writing the manifest
  --verify-content        Verify source and managed variant SHA-256 content
  -h, --help              Show this help
`);
}

function parseVersions(value: string | undefined): ConcreteVersionKey[] {
  const versions = value?.split(',').map((item) => item.trim()).filter(Boolean) ?? [];
  if (versions.length === 0) throw new Error('No versions specified');
  for (const version of versions) {
    if (!REGISTERED_VERSION_KEYS.includes(version as ConcreteVersionKey)) {
      throw new Error(`Invalid version: ${version}`);
    }
  }
  return [...new Set(versions)] as ConcreteVersionKey[];
}

export function parseArgs(argv: string[]) {
  const args = {
    versions: [] as ConcreteVersionKey[],
    all: false,
    force: false,
    dryRun: false,
    verifyContent: false,
    help: false,
  };
  let hasVersionsOption = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--force') args.force = true;
    else if (argument === '--dry-run') args.dryRun = true;
    else if (argument === '--verify-content') args.verifyContent = true;
    else if (argument === '--help' || argument === '-h') args.help = true;
    else if (argument === '--all') args.all = true;
    else if (argument === '--versions' || argument === '--version') {
      index += 1;
      args.versions = parseVersions(argv[index]);
      hasVersionsOption = true;
    } else if (argument?.startsWith('--versions=')) {
      args.versions = parseVersions(argument.slice('--versions='.length));
      hasVersionsOption = true;
    } else if (argument?.startsWith('--version=')) {
      args.versions = parseVersions(argument.slice('--version='.length));
      hasVersionsOption = true;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }

  if (args.help) return args;
  if (args.all && hasVersionsOption) {
    throw new Error('Cannot specify both --all and --version/--versions');
  }
  if (!args.all && !hasVersionsOption) {
    throw new Error('You must specify either --all or --version/--versions');
  }
  if (args.all) args.versions = [...REGISTERED_VERSION_KEYS];
  return args;
}

async function main(): Promise<void> {
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(pc.red(`Error: ${error instanceof Error ? error.message : String(error)}`));
    printHelp();
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    printHelp();
    return;
  }

  const manifestPath = catalogDataPath('data', 'catalog', 'image-assets.json');
  const nextManifest = await syncImageAssets({
    entries: readSourceImageEntries(args.versions),
    manifest: readImageAssetManifestForSync(manifestPath, args.all),
    force: args.force,
    dryRun: args.dryRun,
    verifyContent: args.verifyContent,
  });
  if (!args.dryRun) writeImageAssetManifest(nextManifest, manifestPath);
  console.log(
    `[sync:images:r2] ${args.dryRun ? 'dry run: ' : ''}${
      Object.keys(nextManifest.entries).length
    } manifest entries`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
