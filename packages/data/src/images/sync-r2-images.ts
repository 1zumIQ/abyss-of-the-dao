import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import {
  PUBLISHED_VERSION_KEYS,
  REGISTERED_VERSION_KEYS,
  getCatalogVersionRegistration,
  type ConcreteVersionKey,
} from '@daoyuan/content/versioning';
import cliProgress from 'cli-progress';
import * as Effect from 'effect/Effect';
import pc from 'picocolors';
import sharp, { type ResizeOptions, type SharpOptions } from 'sharp';

import { managedImageOgSize } from '@daoyuan/content/images';

import {
  buildCharacterData,
  buildLoreData,
  emptyHistoryImages,
  emptySourceImageOverrides,
  parseVersionedCharacterOverlayMap,
  resolveCharacterOverlaysForVersion,
  type VersionedCharacterOverlayMap,
} from '../build/data-cleaner';
import { loadExtractionConfig } from '@daoyuan/data/extraction-config';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  inspectStaticImage,
  normalizeStaticWebp,
} from '@daoyuan/data/image-normalizer';
import {
  IMAGE_BLUR_DATA_URL_MAX_LENGTH,
  IMAGE_LQIP_PROFILE,
  LOSSLESS_IMAGE_NORMALIZER_PROFILE,
} from '@daoyuan/data/image-normalizer-profile';
import {
  IMAGE_NAMESPACE,
  OG_PROFILE,
  compareUsages,
  createImageProfileFingerprint,
  imageAssetManifestDataSchema,
  usageKey,
  type ImageAssetManifest,
  type ImageAssetManifestEntry,
  type ImageAssetUsage,
  type ImageAssetVariant,
  type ImageAssetVariantRecord,
} from '@daoyuan/data/image-manifest';
import {
  isManagedImageProviderUrl,
  resolveImageProviderSource,
} from './image-provider';
import {
  applySourceImageOverrides,
  appendSourceImageHistory,
  discoverSourceImages,
  flattenSourceImageDomains,
  resolveSourceImageCharacterNames,
  resolveSourceImageLoreTitles,
  type SourceImageEntry,
} from './portrait-sources';
import { boundedRequest, retrying, RemoteRequestTimedOut } from './remote-request';
export type { SourceImageEntry } from './portrait-sources';
import {
  catalogDataPackageRoot,
  catalogDataPath,
} from '@daoyuan/data/paths';
import { portStep } from '@daoyuan/effect-kit/ports';

const execFileAsync = promisify(execFile);

const DEFAULT_BUCKET = 'daoyuan';
const CACHE_CONTROL = 'public, max-age=31536000, immutable';
const HASH_PREFIX_LENGTH = 10;
const SOURCE_FETCH_IDLE_TIMEOUT_MS = 45_000;
const SOURCE_DECODE_OPTIONS = Object.freeze({
  animated: true,
  failOn: 'warning' as const,
  limitInputPixels: 40_000_000,
  sequentialRead: true,
}) satisfies SharpOptions;

export interface ImageAssetUpload {
  key: string;
  bytes: Buffer;
  contentType: 'image/webp' | 'image/jpeg';
  cacheControl: typeof CACHE_CONTROL;
}

interface ImageVariantOutput {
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
  /** Source of DAOYUAN_ASSET_ORIGIN and the Wrangler upload environment. */
  environment?: Readonly<Record<string, string | undefined>>;
  /** Progress sink; replaces the console and progress bar when given. */
  log?: (message: string) => void;
}

interface ImageAssetSyncSummary {
  dryRun: boolean;
  sourceCount: number;
  skippedCount: number;
  uploadedKeys: string[];
  plannedUploadKeys: string[];
  failures: string[];
  durationMs: number;
}

export interface ImageAssetSyncResult {
  /** The next manifest, or null when any source failed. */
  manifest: ImageAssetManifest | null;
  summary: ImageAssetSyncSummary;
}

export interface UniqueSourceEntry {
  sourceUrl: string;
  usages: ImageAssetUsage[];
  representativeName: string;
}

function hashBuffer(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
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

function buildImageAssetUrl(cdnBaseUrl: string, key: string): string {
  const base = cdnBaseUrl.replace(/\/+$/u, '');
  const encodedKey = key.split('/').map((segment) => encodeURIComponent(segment)).join('/');
  return `${base}/${encodedKey}`;
}

export const transformImageVariants = Effect.fn('data.transform-image-variants')(function* (
  source: Buffer,
  options: TransformImageVariantOptions = {},
): Effect.fn.Return<ImageVariantOutputs, unknown> {
  const metadata = yield* portStep(() => inspectStaticImage(source, SOURCE_DECODE_OPTIONS));
  if (
    !metadata.width
    || !metadata.height
    || !Number.isSafeInteger(metadata.width)
    || !Number.isSafeInteger(metadata.height)
  ) {
    return yield* Effect.fail(new Error('Unable to read source image dimensions'));
  }
  if ((metadata.pages ?? 1) !== 1) {
    return yield* Effect.fail(new Error('Animated source images are not supported'));
  }

  const image = yield* portStep(() => normalizeStaticWebp(
    source,
    {
      image: LOSSLESS_IMAGE_NORMALIZER_PROFILE,
      lqip: IMAGE_LQIP_PROFILE,
      blurDataURLMaxLength: IMAGE_BLUR_DATA_URL_MAX_LENGTH,
    },
    SOURCE_DECODE_OPTIONS,
  ));
  const ogResult = yield* portStep(() => sharp(image.bytes, SOURCE_DECODE_OPTIONS)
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
    .toBuffer({ resolveWithObject: true }));
  if (options.og === undefined) {
    const expected = managedImageOgSize(image.metadata);
    if (ogResult.info.width !== expected.width || ogResult.info.height !== expected.height) {
      return yield* Effect.fail(new Error(
        `OG image is ${ogResult.info.width}x${ogResult.info.height}, the shared profile gives ${
          expected.width}x${expected.height}`,
      ));
    }
  }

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
});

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

/** Downloads a source image; the response may stay idle for at most SOURCE_FETCH_IDLE_TIMEOUT_MS between steps. */
const fetchSourceImage = Effect.fn('data.image-sync.fetch-source')(function* (sourceUrl: string) {
  // One signal for every request of the download: an idle step aborts them all.
  const controller = new AbortController();
  const idleBounded = <A>(step: () => Promise<A>) => Effect.tryPromise({ try: step, catch: (cause) => cause }).pipe(
    Effect.timeoutOrElse({
      duration: SOURCE_FETCH_IDLE_TIMEOUT_MS,
      orElse: () => {
        const idle = new RemoteRequestTimedOut({
          request: 'Source image response', timeoutMs: SOURCE_FETCH_IDLE_TIMEOUT_MS, idle: true,
        });
        controller.abort(idle);
        return Effect.fail(idle);
      },
    }),
  );
  const fetchWithSignal = (url: URL | string, init: Omit<RequestInit, 'signal'> = {}) => fetch(url, {
    ...init,
    signal: controller.signal,
  });
  const resolvedSource = yield* idleBounded(() => runPromise(resolveImageProviderSource(sourceUrl, {
    readText: (url) => runPromise(Effect.gen(function* () {
      const response = yield* portStep(() => fetchWithSignal(url));
      if (!response.ok) {
        return yield* Effect.fail(new Error(
          `Failed to resolve ${sourceUrl} through ${url.href}: ${
            response.status
          } ${response.statusText}`,
        ));
      }
      return yield* portStep(() => response.text());
    })),
  })));
  const response = yield* idleBounded(() => fetchWithSignal(resolvedSource.url, {
    redirect: resolvedSource.sourceKind === 'managed' ? 'error' : 'follow',
  }));
  if (!response.ok) {
    return yield* Effect.fail(new Error(
      `Failed to download ${sourceUrl} from ${resolvedSource.url.href}: ${
        response.status
      } ${response.statusText}`,
    ));
  }
  if (!response.body) {
    return yield* Effect.fail(new Error(
      `Failed to download ${sourceUrl} from ${
        resolvedSource.url.href
      }: empty response body`,
    ));
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = yield* idleBounded(() => reader.read());
    if (done) break;
    chunks.push(value);
  }
  return Buffer.concat(chunks);
});

function defaultFetchImage(sourceUrl: string): Promise<Buffer> {
  return runPromise(retrying(fetchSourceImage(sourceUrl), `Failed to fetch ${sourceUrl}`));
}

function defaultCheckExistingObject(url: string): Promise<boolean> {
  const inspect = boundedRequest(`Inspecting ${url}`, 30_000, (signal) => runPromise(Effect.gen(function* () {
    const response = yield* portStep(() => fetch(url, { method: 'HEAD', redirect: 'error', signal }));
    if (response.status === 404) return false;
    if (!response.ok) {
      return yield* Effect.fail(new Error(`Failed to inspect ${url}: ${response.status} ${response.statusText}`));
    }
    return true;
  })));
  return runPromise(retrying(inspect, `Failed to inspect existing R2 object ${url}`));
}

function defaultFetchExistingObject(url: string): Promise<Buffer | undefined> {
  const read = Effect.gen(function* () {
    const head = yield* boundedRequest(`Inspecting ${url}`, 30_000, (signal) => fetch(url, {
      method: 'HEAD', redirect: 'error', signal,
    }));
    if (head.status === 404) return undefined;
    if (!head.ok) {
      return yield* Effect.fail(new Error(`Failed to inspect ${url}: ${head.status} ${head.statusText}`));
    }
    return yield* boundedRequest(`Verifying ${url}`, 120_000, (signal) => runPromise(Effect.gen(function* () {
      const response = yield* portStep(() => fetch(url, { redirect: 'error', signal }));
      if (!response.ok) {
        return yield* Effect.fail(new Error(`Failed to verify ${url}: ${response.status} ${response.statusText}`));
      }
      return Buffer.from((yield* portStep(() => response.arrayBuffer())));
    })));
  });
  return runPromise(retrying(read, `Failed to inspect existing R2 object ${url}`));
}

const defaultUploadObject = Effect.fn('data.default-upload-object')(function* (
  bucket: string,
  upload: ImageAssetUpload,
  environment: Readonly<Record<string, string | undefined>>,
): Effect.fn.Return<void, unknown> {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-r2-image-'));
  const temporaryPath = path.join(temporaryDirectory, path.basename(upload.key));
  yield* Effect.gen(function* () {
    fs.writeFileSync(temporaryPath, upload.bytes);
    yield* retrying(portStep(() => execFileAsync('pnpm', [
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
    ], { cwd: catalogDataPackageRoot, env: { ...environment } as NodeJS.ProcessEnv })), `Failed to upload ${upload.key}`);
  }).pipe(Effect.ensuring(Effect.sync(() => {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  })));
});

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

function selectImageRepresentativeName(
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
  const usageOwners = new Map<string, SourceImageEntry['entityType']>();
  const groups = new Map<string, ImageAssetUsage[]>();

  for (const entry of entries) {
    const sourceUrl = entry.sourceUrl.trim();
    const usage: ImageAssetUsage = {
      version: entry.version,
      name: entry.name,
      index: entry.index,
    };
    const key = usageKey(usage);
    const previousOwner = usageOwners.get(key);
    if (previousOwner && previousOwner !== entry.entityType) {
      throw new Error(
        `Canonical image owner collision for ${key}: ${previousOwner} and ${entry.entityType}`,
      );
    }
    usageOwners.set(key, entry.entityType);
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

export const syncImageAssets = Effect.fn('data.sync-image-assets')(function* (
  options: SyncImageAssetsOptions,
): Effect.fn.Return<ImageAssetManifest, unknown> {
  const { manifest, summary } = yield* portStep(() => syncImageAssetsWithSummary(options));
  if (!manifest) {
    return yield* Effect.fail(new Error(
      `Failed to sync ${summary.failures.length} image asset(s):\n${summary.failures.join('\n')}`,
    ));
  }
  return manifest;
});

/** Synchronizes image assets and reports what was uploaded, planned and skipped. */
export function syncImageAssetsWithSummary({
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
  environment = process.env,
  uploadObject = (upload) => runPromise(defaultUploadObject(bucket, upload, environment)),
  silent = environment.NODE_ENV === 'test',
  log: logSink,
}: SyncImageAssetsOptions): Promise<ImageAssetSyncResult> {
  return runPromise(Effect.gen(function* () {
    const resolvedCdnBaseUrl = cdnBaseUrl ?? readAssetOrigin(environment);
    const parsedManifest = imageAssetManifestDataSchema.parse(manifest);
    const profileFingerprint = createImageProfileFingerprint();
    const syncedVersions = new Set(entries.map((entry) => entry.version));
    if (
      parsedManifest.profileFingerprint !== profileFingerprint
      && !allRegisteredVersionsAreSynced(syncedVersions)
    ) {
      return yield* Effect.fail(new Error('The image profile changed; sync all registered versions together'));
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
    const uploadedKeys: string[] = [];
    const plannedUploadKeys: string[] = [];
    let skippedCount = 0;
    const startedAt = Date.now();

    let multibar: cliProgress.MultiBar | undefined;
    let bar: cliProgress.SingleBar | undefined;
    if (!logSink && !silent && process.stdout.isTTY) {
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
      if (logSink) {
        logSink(message.trim());
      } else if (multibar) {
        multibar.log(message);
      } else if (!silent) {
        console.log(message.trim());
      }
    };

    const reuseExistingObject = Effect.fn('data.reuse-existing-object')(function* (
      key: string,
      url: string,
      outputHash: string,
    ): Effect.fn.Return<boolean, unknown> {
      const existingBytes = yield* portStep(() => fetchObject(url));
      if (!existingBytes) return false;
      const existingHash = hashBuffer(existingBytes);
      if (existingHash !== outputHash) {
        return yield* Effect.fail(new Error(
          `Existing immutable R2 object hash mismatch for ${key}: ${
            existingHash
          } != ${outputHash}`,
        ));
      }
      return true;
    });

    const validateManagedReuse = Effect.fn('data.validate-managed-reuse')(function* ({
      sourceUrl,
      sourceHash,
      variants,
    }: Pick<ImageAssetManifestEntry, 'sourceUrl' | 'sourceHash' | 'variants'>): Effect.fn.Return<{
      reusable: boolean;
      missingVariantKeys: string[];
    }, unknown> {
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
          const bytes = yield* portStep(() => fetchObject(url));
          if (!bytes) {
            if (asset.isSource) {
              return yield* Effect.fail(new Error(`Managed CDN source is missing: ${url}`));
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
            return yield* Effect.fail(new Error(
              `Managed immutable asset hash mismatch for ${url}: ${
                actualHash
              } != ${asset.expectedHash}`,
            ));
          }
          continue;
        }

        if (!(yield* portStep(() => checkObject(url)))) {
          if (asset.isSource) {
            return yield* Effect.fail(new Error(`Managed CDN source is missing: ${url}`));
          }
          missingVariantKeys.push(...asset.variantKeys);
        }
      }

      return {
        reusable: !sourceChanged && missingVariantKeys.length === 0,
        missingVariantKeys,
      };
    });

    let activeIndex = 0;
    const syncEntry = Effect.fn('data.image-sync.entry')(function* (
      entry: UniqueSourceEntry,
      displayName: string,
    ): Effect.fn.Return<void, unknown> {
      const existing = parsedManifest.entries[entry.sourceUrl];
      const managedSource = isManagedImageProviderUrl(entry.sourceUrl);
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
          const validation = yield* validateManagedReuse({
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
            const source = yield* portStep(() => fetchImage(entry.sourceUrl));
            const sourceHash = hashBuffer(source);
            if (sourceHash !== reuseMatch.variants.image.outputHash) {
              return yield* Effect.fail(new Error(
                `Managed main image hash mismatch for ${entry.sourceUrl}: ${
                  sourceHash
                } != ${reuseMatch.variants.image.outputHash}`,
              ));
            }
            const outputs = yield* transformImageVariants(source);
            const imageOutputHash = hashBuffer(outputs.image.bytes);
            const ogOutputHash = hashBuffer(outputs.og.bytes);
            if (
              imageOutputHash !== reuseMatch.variants.image.outputHash
              || ogOutputHash !== reuseMatch.variants.og.outputHash
            ) {
              return yield* Effect.fail(new Error(
                `Managed OG regeneration did not reproduce the current image profile for ${
                  entry.sourceUrl
                }`,
              ));
            }
            const shouldUploadOg = !(yield* reuseExistingObject(
              reuseMatch.variants.og.key,
              reuseMatch.variants.og.url,
              reuseMatch.variants.og.outputHash,
            ));
            if (!dryRun && shouldUploadOg) {
              yield* portStep(() => uploadObject({
                key: reuseMatch.variants.og.key,
                bytes: outputs.og.bytes,
                contentType: 'image/jpeg',
                cacheControl: CACHE_CONTROL,
              }));
            }
            if (shouldUploadOg) {
              (dryRun ? plannedUploadKeys : uploadedKeys).push(reuseMatch.variants.og.key);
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

      const source = yield* portStep(() => fetchImage(entry.sourceUrl));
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

      const outputs = yield* transformImageVariants(source);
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
          ? (yield* reuseExistingObject(imageKey, imageUrl, imageOutputHash))
          : (yield* portStep(() => checkObject(imageUrl)));
        if (!imageExists) {
          shouldUploadImage = true;
          imageKnownMissing = true;
        }
      }
      if (managedSource && !shouldUploadOg) {
        const ogExists = verifyContent
          ? (yield* reuseExistingObject(ogKey, ogUrl, ogOutputHash))
          : (yield* portStep(() => checkObject(ogUrl)));
        if (!ogExists) {
          shouldUploadOg = true;
          ogKnownMissing = true;
        }
      }

      if (shouldUploadImage && !imageKnownMissing) {
        shouldUploadImage = !(yield* reuseExistingObject(
          imageKey,
          imageUrl,
          imageOutputHash,
        ));
      }
      if (shouldUploadOg && !ogKnownMissing) {
        shouldUploadOg = !(yield* reuseExistingObject(ogKey, ogUrl, ogOutputHash));
      }
      if (!dryRun && shouldUploadImage) {
        yield* portStep(() => uploadObject({
          key: imageKey,
          bytes: outputs.image.bytes,
          contentType: 'image/webp',
          cacheControl: CACHE_CONTROL,
        }));
      }
      if (!dryRun && shouldUploadOg) {
        yield* portStep(() => uploadObject({
          key: ogKey,
          bytes: outputs.og.bytes,
          contentType: 'image/jpeg',
          cacheControl: CACHE_CONTROL,
        }));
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
      const pendingUploadKeys = [
        ...(shouldUploadImage ? [imageKey] : []),
        ...(shouldUploadOg ? [ogKey] : []),
      ];
      (dryRun ? plannedUploadKeys : uploadedKeys).push(...pendingUploadKeys);
      const totalBytes = outputs.image.info.size + outputs.og.info.size;
      log(dryRun
        ? `${pc.yellow(`⚠ [Dry Run] ${displayName} (${formatBytes(totalBytes)})`)}\n`
        : `${pc.green(`↑ [Processed] ${displayName} (${formatBytes(totalBytes)})`)}\n`);
    });
    const processEntry = (entry: UniqueSourceEntry): Effect.Effect<void> => {
      const displayName = `${IMAGE_NAMESPACE}/${entry.representativeName}`;
      return syncEntry(entry, displayName).pipe(
        // Every way one source fails, a thrown one included, is that source's
        // reported failure; the others still sync, and the run reports it.
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          failures.push(
            `${entry.representativeName}: ${error instanceof Error ? error.message : String(error)}`,
          );
          log(`${pc.red(`✗ [Failed] ${displayName}`)}\n`);
        })),
        Effect.ensuring(Effect.sync(() => {
          bar?.increment(1, { status: `Syncing: ${entry.representativeName}` });
        })),
      );
    };

    const worker = Effect.gen(function* () {
      while (activeIndex < groupedEntries.length) {
        const currentIndex = activeIndex;
        activeIndex += 1;
        const entry = groupedEntries[currentIndex];
        if (entry) yield* processEntry(entry);
      }
    });
    yield* Effect.all(Array.from({ length: 4 }, () => worker), { concurrency: 'unbounded', discard: true });
    bar?.update(groupedEntries.length, { status: 'Done!' });
    multibar?.stop();

    const durationMs = Date.now() - startedAt;
    if (logSink || !silent) {
      (logSink ?? console.log)(
        `[images:sync] ${groupedEntries.length} sources, ${
          dryRun
            ? `${plannedUploadKeys.length} objects would upload`
            : `${uploadedKeys.length} objects uploaded`
        }, `
        + `${skippedCount} sources skipped, ${(durationMs / 1_000).toFixed(1)}s`,
      );
    }
    const summary: ImageAssetSyncSummary = {
      dryRun,
      sourceCount: groupedEntries.length,
      skippedCount,
      uploadedKeys: uploadedKeys.sort((left, right) => left.localeCompare(right)),
      plannedUploadKeys: plannedUploadKeys.sort((left, right) => left.localeCompare(right)),
      failures,
      durationMs,
    };
    if (failures.length > 0) return { manifest: null, summary };

    const nextManifest = imageAssetManifestDataSchema.parse({
      generatedAt: now().toISOString(),
      profileFingerprint,
      entries: Object.fromEntries(
        Object.entries(nextEntries).sort(([left], [right]) => left.localeCompare(right)),
      ),
    });
    return { manifest: nextManifest, summary };
  }));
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
  return catalogDataPath(sourceFile);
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
    const characterImages = appendSourceImageHistory(
      applySourceImageOverrides(
        discoveredImages.character,
        manualOverlays.sourceImages[version],
      ),
      manualOverlays.historyImages[version],
    );
    const characters = buildCharacterData(
      source,
      new Date(0),
      resolveCharacterOverlaysForVersion({}, manualOverlays, version),
      version,
      manualOverlays.textReplacements,
      extractionConfig,
    ).characters;
    const loreEntries = buildLoreData(
      source,
      new Date(0),
      version,
      extractionConfig,
    ).entries;
    return flattenSourceImageDomains(
      version,
      {
        character: resolveSourceImageCharacterNames(
          characterImages,
          characters,
          `${version} character source images`,
        ),
        sect: resolveSourceImageLoreTitles(
          discoveredImages.sect,
          loreEntries,
          `${version} sect source images`,
        ),
      },
    );
  });
}

/** The checked-in manifest that `daoyuan assets images sync` reads and writes. */
export const IMAGE_ASSET_MANIFEST_PATH = catalogDataPath('data', 'catalog', 'image-assets.json');

/** Validates requested registered versions, deduplicated in request order. */
export function resolveImageSyncVersions(values: readonly string[]): ConcreteVersionKey[] {
  const versions = values.map((item) => item.trim()).filter(Boolean);
  if (versions.length === 0) throw new Error('No versions specified');
  for (const version of versions) {
    if (!REGISTERED_VERSION_KEYS.includes(version as ConcreteVersionKey)) {
      throw new Error(`Invalid version: ${version}`);
    }
  }
  return [...new Set(versions)] as ConcreteVersionKey[];
}
