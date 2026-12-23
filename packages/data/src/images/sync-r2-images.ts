import { IMAGE_BLUR_DATA_URL_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { execFile, type ExecFileException } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import {
  PUBLISHED_VERSION_KEYS,
  REGISTERED_VERSION_KEYS,
  isRegisteredVersionKey,
  type ConcreteVersionKey,
} from '@daoyuan/content/versioning';
import * as Effect from 'effect/Effect';
import pc from 'picocolors';
import sharp, { type SharpOptions } from 'sharp';

import { managedImageOgSize } from '@daoyuan/content/images';

import { extractCatalogVersion, readCharacterOverlays } from '../build/catalog-extraction';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  inspectStaticImage,
  normalizeStaticWebp,
} from '@daoyuan/data/image-normalizer';
import {
  IMAGE_LQIP_PROFILE,
  LOSSLESS_IMAGE_NORMALIZER_PROFILE,
} from '@daoyuan/data/image-normalizer-profile';
import {
  IMAGE_BUCKET,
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
import { flattenSourceImageDomains, type SourceImageEntry } from './portrait-sources';
import { boundedRequest, retrying, RemoteRequestTimedOut } from './remote-request';
export type { SourceImageEntry } from './portrait-sources';
import { catalogDataPackageRoot } from '@daoyuan/data/paths';
import { portStep } from '@daoyuan/effect-kit/ports';

const execFileAsync = promisify(execFile);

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

export interface SyncImageAssetsOptions {
  entries: SourceImageEntry[];
  manifest: ImageAssetManifest;
  cdnBaseUrl: string;
  force?: boolean;
  dryRun?: boolean;
  verifyContent?: boolean;
  now?: () => Date;
  fetchImage?: (sourceUrl: string) => Promise<Buffer>;
  checkExistingObject?: (url: string) => Promise<boolean>;
  fetchExistingObject?: (url: string) => Promise<Buffer | undefined>;
  uploadObject?: (upload: ImageAssetUpload) => Promise<void>;
  /** The Wrangler upload environment. */
  environment?: Readonly<Record<string, string | undefined>>;
  /** Progress sink. */
  log: (message: string) => void;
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
      width: OG_PROFILE.width,
      fit: OG_PROFILE.fit,
      withoutEnlargement: OG_PROFILE.withoutEnlargement,
    })
    .jpeg({
      quality: OG_PROFILE.quality,
      mozjpeg: OG_PROFILE.mozjpeg,
    })
    .toBuffer({ resolveWithObject: true }));
  const expected = managedImageOgSize(image.metadata);
  if (ogResult.info.width !== expected.width || ogResult.info.height !== expected.height) {
    return yield* Effect.fail(new Error(
      `OG image is ${ogResult.info.width}x${ogResult.info.height}, the shared profile gives ${
        expected.width}x${expected.height}`,
    ));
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
  record: ImageAssetVariantRecord,
  representativeName: string,
  variant: ImageAssetVariant,
): boolean {
  return record.key === buildImageAssetKey({
    name: representativeName,
    variant,
    outputHash: record.outputHash,
  });
}

function hasReusableManifestEntry(
  existing: ImageAssetManifestEntry | undefined,
  profileFingerprint: string,
  representativeName: string,
): existing is ImageAssetManifestEntry {
  return Boolean(
    existing
    && existing.profileFingerprint === profileFingerprint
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

/**
 * Why Wrangler did not upload: how it ended and Cloudflare's error code. Its
 * output and command line name local paths, so they stay out.
 */
function uploadFailure(key: string, { code, signal, stderr }: ExecFileException): Error {
  const end = signal ? `terminated by ${signal}` : typeof code === 'number' ? `exit code ${code}` : code ?? 'unknown';
  const provider = /\[code: \d+\]/u.exec(stderr ?? '')?.[0];
  return new Error(`Wrangler could not upload ${key} (${end})${provider ? ` ${provider}` : ''}`);
}

const defaultUploadObject = Effect.fn('data.default-upload-object')(function* (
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
      `${IMAGE_BUCKET}/${upload.key}`,
      '--file',
      temporaryPath,
      '--content-type',
      upload.contentType,
      '--cache-control',
      upload.cacheControl,
      '--remote',
    ], { cwd: catalogDataPackageRoot, env: { ...environment } as NodeJS.ProcessEnv }), (error) => uploadFailure(upload.key, error as ExecFileException)), `Failed to upload ${upload.key}`);
  }).pipe(Effect.ensuring(Effect.sync(() => {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  })));
});

/** A failure's message and those of its causes: a failed `fetch` names its reason only there. */
function describeFailure(error: unknown): string {
  const messages: string[] = [];
  let current = error;
  while (current instanceof Error && messages.length < 5) {
    messages.push(current.message);
    current = current.cause;
  }
  return messages.join(': ') || 'unknown failure';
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

/** Synchronizes image assets and reports what was uploaded, planned and skipped. */
export function syncImageAssetsWithSummary({
  entries,
  manifest,
  cdnBaseUrl,
  force = false,
  dryRun = false,
  verifyContent = false,
  now = () => new Date(),
  fetchImage = defaultFetchImage,
  checkExistingObject = defaultCheckExistingObject,
  fetchExistingObject = defaultFetchExistingObject,
  environment = process.env,
  uploadObject = (upload) => runPromise(defaultUploadObject(upload, environment)),
  log,
}: SyncImageAssetsOptions): Promise<ImageAssetSyncResult> {
  return runPromise(Effect.gen(function* () {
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
            log(pc.gray(`✔ [Skipped] ${displayName} (managed asset match)`));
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
              ? pc.yellow(`⚠ [Dry Run] ${displayName} (repair managed OG)`)
              : pc.green(`↑ [Processed] ${displayName} (repaired managed OG)`));
            return;
          }
        }
      }

      if (
        !managedSource
        && !force
        && !verifyContent
        && hasReusableManifestEntry(
          existing,
          profileFingerprint,
          entry.representativeName,
        )
      ) {
        nextEntries[entry.sourceUrl] = { ...existing, usages: entry.usages };
        skippedCount += 1;
        log(pc.gray(`✔ [Skipped] ${displayName} (manifest match)`));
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
          existing,
          profileFingerprint,
          entry.representativeName,
        )
      ) {
        nextEntries[entry.sourceUrl] = { ...existing, usages: entry.usages };
        skippedCount += 1;
        log(pc.gray(`✔ [Skipped] ${displayName} (content match)`));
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
      const imageUrl = buildImageAssetUrl(cdnBaseUrl, imageKey);
      const ogUrl = buildImageAssetUrl(cdnBaseUrl, ogKey);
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
        ? pc.yellow(`⚠ [Dry Run] ${displayName} (${formatBytes(totalBytes)})`)
        : pc.green(`↑ [Processed] ${displayName} (${formatBytes(totalBytes)})`));
    });
    const processEntry = (entry: UniqueSourceEntry): Effect.Effect<void> => {
      const displayName = `${IMAGE_NAMESPACE}/${entry.representativeName}`;
      return syncEntry(entry, displayName).pipe(
        // One source's failure is reported with the summary while the others
        // still sync. A bug stops the run with its own stack.
        Effect.catch((error) => Effect.sync(() => {
          failures.push(
            `${entry.representativeName}: ${describeFailure(error)}`,
          );
          log(pc.red(`✗ [Failed] ${displayName}`));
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

    const durationMs = Date.now() - startedAt;
    log(
      `[images:sync] ${groupedEntries.length} sources, ${
        dryRun
          ? `${plannedUploadKeys.length} objects would upload`
          : `${uploadedKeys.length} objects uploaded`
      }, `
      + `${skippedCount} sources skipped, ${(durationMs / 1_000).toFixed(1)}s`,
    );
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

/** Every source image the selected series' records own, in usage order. */
export function readSourceImageEntries(
  versions: readonly ConcreteVersionKey[] = REGISTERED_VERSION_KEYS,
): SourceImageEntry[] {
  const overlays = readCharacterOverlays();
  // Image discovery never depends on when the records were generated.
  return versions.flatMap((version) => flattenSourceImageDomains(
    version,
    extractCatalogVersion(version, overlays, new Date(0)).sourceImages,
  ));
}

/** Validates requested registered versions, deduplicated in request order. */
export function resolveImageSyncVersions(values: readonly string[]): ConcreteVersionKey[] {
  const versions = values.map((item) => item.trim()).filter(Boolean).map((version) => {
    if (!isRegisteredVersionKey(version)) throw new Error(`Invalid version: ${version}`);
    return version;
  });
  if (versions.length === 0) throw new Error('No versions specified');
  return [...new Set(versions)];
}
