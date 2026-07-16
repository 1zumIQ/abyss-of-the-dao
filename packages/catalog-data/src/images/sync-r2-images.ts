import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import sharp, { type JpegOptions, type ResizeOptions, type Sharp, type WebpOptions } from 'sharp';
import cliProgress from 'cli-progress';
import pc from 'picocolors';
import {
  PUBLISHED_VERSION_KEYS,
  REGISTERED_VERSION_KEYS,
  getCatalogVersionCapabilities,
  getCatalogVersionRegistration,
  type ConcreteVersionKey,
} from '@daoyuan/catalog/versioning';
import { normalizePortraitVariant, type PortraitVariant } from '@daoyuan/catalog/character/domain';
import {
  applySourceImageMapOverrides,
  emptySourceImageOverrides,
  extractImageMapFromDeclaration,
  extractOptionalImageMapFromDeclaration,
  parseVersionedCharacterOverlayMap,
  resolveCharacterOverlaysForVersion,
} from '../build/data-cleaner';
import {
  catalogDataPackageRoot,
  catalogDataPath,
  monorepoRoot,
} from '@daoyuan/catalog-data/paths';

const execFileAsync = promisify(execFile);

const DEFAULT_BUCKET = 'daoyuan';
const DEFAULT_CDN_BASE_URL = 'https://cdn.daoyuan.mayuworld.com';
const CACHE_CONTROL = 'public, max-age=31536000, immutable';
const DEFAULT_THUMB_SIZE = { width: 512, height: 768 };
const DEFAULT_OG_WIDTH = 512;
const VARIANT_CONFIG = {
  portrait: {
    format: 'webp',
    lossless: true,
    effort: 6,
    exact: true,
  },
  thumb: {
    format: 'webp',
    width: DEFAULT_THUMB_SIZE.width,
    height: DEFAULT_THUMB_SIZE.height,
    fit: 'outside',
    position: 'centre',
    quality: 88,
    effort: 6,
    smartSubsample: true,
  },
  og: {
    format: 'jpeg',
    width: DEFAULT_OG_WIDTH,
    quality: 88,
    mozjpeg: true,
  },
} as const;

export type ImageAssetVariant = 'portrait' | 'thumb' | 'og';

export interface SourceImageEntry {
  version: ConcreteVersionKey;
  name: string;
  portraitVariant: PortraitVariant;
  sourceUrl: string;
}

export interface ImageAssetVariantRecord {
  key: string;
  url: string;
  hash: string;
  outputHash?: string;
  width: number;
  height: number;
  bytes: number;
}

export interface ImageAssetUsage {
  version: ConcreteVersionKey;
  name: string;
  portraitVariant: PortraitVariant;
}

export interface ImageAssetManifestEntry {
  sourceUrl: string;
  sourceHash: string;
  variantConfigFingerprint: string;
  ogVariantConfigFingerprint?: string;
  usages: ImageAssetUsage[];
  variants: Partial<Record<ImageAssetVariant, ImageAssetVariantRecord>> & {
    portrait: ImageAssetVariantRecord;
    thumb: ImageAssetVariantRecord;
  };
}

export interface ImageAssetManifest {
  schemaVersion: 3;
  generatedAt: string;
  variantConfigFingerprint: string;
  entries: Record<string, ImageAssetManifestEntry>;
}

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
  portrait: ImageVariantOutput;
  thumb: ImageVariantOutput;
  og: ImageVariantOutput;
}

export interface TransformImageVariantOptions {
  thumb?: {
    width?: number;
    height?: number;
    kernel?: ResizeOptions['kernel'];
  };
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
  uploadObject?: (upload: ImageAssetUpload) => Promise<void>;
  silent?: boolean;
}

type RawSourceJson = {
  data?: {
    extensions?: {
      regex_scripts?: Array<{
        scriptName?: unknown;
        replaceString?: unknown;
      }>;
    };
  };
};

function hashBuffer(bytes: Buffer): string {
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

export function createVariantConfigFingerprint(): string {
  return createHash('sha256')
    .update(stableJson({
      portrait: VARIANT_CONFIG.portrait,
      thumb: VARIANT_CONFIG.thumb,
    }))
    .digest('hex')
    .slice(0, 16);
}

function createOgVariantConfigFingerprint(): string {
  return createHash('sha256').update(stableJson(VARIANT_CONFIG.og)).digest('hex').slice(0, 16);
}

export function createImageAssetManifest(now: Date = new Date(0)): ImageAssetManifest {
  return {
    schemaVersion: 3,
    generatedAt: now.toISOString(),
    variantConfigFingerprint: createVariantConfigFingerprint(),
    entries: {},
  };
}

export function buildImageAssetKey({
  name,
  variant,
  hash,
  ext,
}: {
  name: string;
  variant: ImageAssetVariant;
  hash: string;
  ext: 'webp' | 'jpg';
}): string {
  return `characters/images/${name}.${variant}.${hash}.${ext}`;
}

export function buildImageAssetUrl(cdnBaseUrl: string, key: string): string {
  const base = cdnBaseUrl.replace(/\/+$/, '');
  const encodedKey = key.split('/').map((segment) => encodeURIComponent(segment)).join('/');
  return `${base}/${encodedKey}`;
}

export function selectHashPrefix(fullHash: string, isTaken: (prefix: string) => boolean): string {
  const shortPrefix = fullHash.slice(0, 6);
  if (!isTaken(shortPrefix)) return shortPrefix;
  return fullHash.slice(0, 10);
}

async function toWebpBuffer(image: Sharp, options: WebpOptions): Promise<ImageVariantOutput> {
  const { data, info } = await image.webp(options).toBuffer({ resolveWithObject: true });
  return {
    bytes: data,
    info: {
      format: info.format,
      width: info.width,
      height: info.height,
      size: info.size,
    },
  };
}

async function toJpegBuffer(image: Sharp, options: JpegOptions): Promise<ImageVariantOutput> {
  const { data, info } = await image.jpeg(options).toBuffer({ resolveWithObject: true });
  return {
    bytes: data,
    info: {
      format: info.format,
      width: info.width,
      height: info.height,
      size: info.size,
    },
  };
}

export async function transformImageVariants(
  source: Buffer,
  options: TransformImageVariantOptions = {},
): Promise<ImageVariantOutputs> {
  const metadata = await sharp(source).metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error('Unable to read source image dimensions');
  }

  const portrait = await toWebpBuffer(
    sharp(source),
    VARIANT_CONFIG.portrait,
  );
  const thumb = await toWebpBuffer(
    sharp(source)
      .resize({
        width: options.thumb?.width ?? DEFAULT_THUMB_SIZE.width,
        height: options.thumb?.height ?? DEFAULT_THUMB_SIZE.height,
        fit: VARIANT_CONFIG.thumb.fit,
        kernel: options.thumb?.kernel,
      }),
    {
      quality: VARIANT_CONFIG.thumb.quality,
      effort: VARIANT_CONFIG.thumb.effort,
      smartSubsample: VARIANT_CONFIG.thumb.smartSubsample,
    },
  );
  const og = await toJpegBuffer(
    sharp(source)
      .resize({
        width: options.og?.width ?? VARIANT_CONFIG.og.width,
        fit: 'inside',
        withoutEnlargement: false,
        kernel: options.og?.kernel,
      }),
    {
      quality: VARIANT_CONFIG.og.quality,
      mozjpeg: VARIANT_CONFIG.og.mozjpeg,
    },
  );

  return { portrait, thumb, og };
}

function hasReusableManifestEntry(
  sourceUrl: string,
  existing: ImageAssetManifestEntry | undefined,
  variantConfigFingerprint: string,
  representativeName: string,
): existing is ImageAssetManifestEntry {
  const ogVariantConfigFingerprint = createOgVariantConfigFingerprint();
  return Boolean(
    existing
    && existing.sourceUrl === sourceUrl
    && existing.sourceHash
    && existing.variantConfigFingerprint === variantConfigFingerprint
    && existing.ogVariantConfigFingerprint === ogVariantConfigFingerprint
    && existing.variants.portrait?.url
    && existing.variants.thumb?.url
    && existing.variants.og?.url
    && isVariantRecordNamedFor(existing.variants.portrait, representativeName, 'portrait')
    && isVariantRecordNamedFor(existing.variants.thumb, representativeName, 'thumb')
    && isVariantRecordNamedFor(existing.variants.og, representativeName, 'og'),
  );
}

function isVariantRecordNamedFor(
  variantRecord: ImageAssetVariantRecord | undefined,
  representativeName: string,
  variant: ImageAssetVariant,
): variantRecord is ImageAssetVariantRecord {
  if (!variantRecord) return false;
  const ext = variant === 'og' ? 'jpg' : 'webp';
  return variantRecord.key === buildImageAssetKey({
    name: representativeName,
    variant,
    hash: variantRecord.hash,
    ext,
  });
}

function usedVariantKeys(manifest: ImageAssetManifest, currentEntryKey: string): Set<string> {
  const used = new Set<string>();
  for (const [entryKey, entry] of Object.entries(manifest.entries)) {
    if (entryKey === currentEntryKey) continue;
    for (const variant of Object.values(entry.variants)) {
      if (variant) used.add(variant.key);
    }
  }
  return used;
}

function isVariantKeyCollision(
  key: string,
  existingVariant: ImageAssetVariantRecord | undefined,
  outputHash: string,
  usedKeys: ReadonlySet<string>,
): boolean {
  if (usedKeys.has(key)) return true;
  return Boolean(
    existingVariant
    && existingVariant.key === key
    && existingVariant.outputHash
    && existingVariant.outputHash !== outputHash,
  );
}

async function withRetry<T>(
  fn: () => Promise<T>,
  contextName: string,
  retries = 3,
  delayMs = 1000,
  backoffFactor = 2,
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      attempt++;
      if (attempt > retries) {
        throw error;
      }
      const delay = delayMs * Math.pow(backoffFactor, attempt - 1);
      const jitter = Math.random() * 0.2 * delay;
      const totalDelay = delay + jitter;
      console.warn(
        pc.yellow(
          `\n⚠ [Retry ${attempt}/${retries}] Failed in ${contextName}. Retrying in ${Math.round(
            totalDelay,
          )}ms... Error: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
      await new Promise((resolve) => setTimeout(resolve, totalDelay));
    }
  }
}

async function defaultFetchImage(sourceUrl: string): Promise<Buffer> {
  return withRetry(async () => {
    const response = await fetch(sourceUrl);
    if (!response.ok) {
      throw new Error(`Failed to download ${sourceUrl}: ${response.status} ${response.statusText}`);
    }
    return Buffer.from(await response.arrayBuffer());
  }, `fetch image (${sourceUrl})`);
}

async function defaultUploadObject(bucket: string, upload: ImageAssetUpload): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-r2-image-'));
  const tmpPath = path.join(tmpDir, path.basename(upload.key));

  try {
    fs.writeFileSync(tmpPath, upload.bytes);
    await withRetry(async () => {
      await execFileAsync('pnpm', [
        'exec',
        'wrangler',
        'r2',
        'object',
        'put',
        `${bucket}/${upload.key}`,
        '--file',
        tmpPath,
        '--content-type',
        upload.contentType,
        '--cache-control',
        upload.cacheControl,
        '--remote',
      ], { cwd: monorepoRoot });
    }, `upload R2 object (${upload.key})`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

export interface UniqueSourceEntry {
  sourceUrl: string;
  usages: ImageAssetUsage[];
  representativeName: string;
}

function sortUsages(usages: ImageAssetUsage[]): ImageAssetUsage[] {
  return usages.sort((a, b) => (
    a.version.localeCompare(b.version)
    || a.name.localeCompare(b.name)
    || a.portraitVariant.localeCompare(b.portraitVariant)
  ));
}

function hasUsage(usages: ImageAssetUsage[], usage: ImageAssetUsage): boolean {
  return usages.some((item) => (
    item.version === usage.version
    && item.name === usage.name
    && item.portraitVariant === usage.portraitVariant
  ));
}

function mergeUsages(left: ImageAssetUsage[], right: ImageAssetUsage[]): ImageAssetUsage[] {
  const merged = [...left];
  for (const usage of right) {
    if (!hasUsage(merged, usage)) {
      merged.push(usage);
    }
  }
  return sortUsages(merged);
}

function mergeSyncedUsages(
  existing: ImageAssetUsage[],
  incoming: ImageAssetUsage[],
  syncedVersions: ReadonlySet<ConcreteVersionKey>,
): ImageAssetUsage[] {
  const preserved = existing.filter((usage) => (
    !syncedVersions.has(usage.version)
    || hasUsage(incoming, usage)
  ));
  return mergeUsages(preserved, incoming);
}

export function selectImageRepresentativeName(
  usages: readonly ImageAssetUsage[],
  publishedVersions: readonly ConcreteVersionKey[] = PUBLISHED_VERSION_KEYS,
): string {
  const published = new Set<ConcreteVersionKey>(publishedVersions);
  const publishedNames = usages
    .filter((usage) => published.has(usage.version))
    .map((usage) => usage.name);
  const candidateNames = publishedNames.length > 0
    ? publishedNames
    : usages.map((usage) => usage.name);
  return [...new Set(candidateNames)].sort((left, right) => left.localeCompare(right))[0]
    ?? 'unknown';
}

export function groupEntriesBySourceUrl(entries: SourceImageEntry[]): UniqueSourceEntry[] {
  const groups = new Map<string, ImageAssetUsage[]>();
  for (const entry of entries) {
    const url = entry.sourceUrl.trim();
    if (!url) continue;

    const usages = groups.get(url) ?? [];
    groups.set(url, usages);

    const usage = {
      version: entry.version,
      name: entry.name,
      portraitVariant: entry.portraitVariant,
    };
    if (!hasUsage(usages, usage)) {
      usages.push(usage);
    }
  }

  const uniqueEntries: UniqueSourceEntry[] = [];
  for (const [sourceUrl, usages] of groups.entries()) {
    sortUsages(usages);
    uniqueEntries.push({
      sourceUrl,
      usages,
      representativeName: selectImageRepresentativeName(usages),
    });
  }

  uniqueEntries.sort((a, b) => a.sourceUrl.localeCompare(b.sourceUrl));
  return uniqueEntries;
}

export async function syncImageAssets({
  entries,
  manifest,
  bucket = DEFAULT_BUCKET,
  cdnBaseUrl = DEFAULT_CDN_BASE_URL,
  force = false,
  dryRun = false,
  verifyContent = false,
  now = () => new Date(),
  fetchImage = defaultFetchImage,
  uploadObject = (upload) => defaultUploadObject(bucket, upload),
  silent = process.env.NODE_ENV === 'test',
}: SyncImageAssetsOptions): Promise<ImageAssetManifest> {
  const variantConfigFingerprint = createVariantConfigFingerprint();
  const ogVariantConfigFingerprint = createOgVariantConfigFingerprint();
  const nextManifest: ImageAssetManifest = {
    schemaVersion: 3,
    generatedAt: now().toISOString(),
    variantConfigFingerprint,
    entries: { ...manifest.entries },
  };
  const failures: string[] = [];

  const syncedVersions = new Set(entries.map((entry) => entry.version));
  const publishedVersions = new Set<ConcreteVersionKey>(PUBLISHED_VERSION_KEYS);
  const syncingOnlyUnpublishedVersions = [...syncedVersions].every(
    (version) => !publishedVersions.has(version),
  );
  const uniqueEntries = groupEntriesBySourceUrl(entries).map((entry) => {
    const usages = mergeSyncedUsages(
      manifest.entries[entry.sourceUrl]?.usages ?? [],
      entry.usages,
      syncedVersions,
    );
    return {
      ...entry,
      usages,
      representativeName: selectImageRepresentativeName(usages),
    };
  });

  let uploadedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const startTime = Date.now();

  let multibar: cliProgress.MultiBar | undefined;
  let bar: cliProgress.SingleBar | undefined;

  const isTTY = !silent && process.stdout.isTTY;

  if (isTTY) {
    multibar = new cliProgress.MultiBar({
      clearOnComplete: false,
      hideCursor: true,
      format: `${pc.cyan('{bar}')} | {percentage}% | {value}/{total} | {status}`,
      barCompleteChar: '\u2588',
      barIncompleteChar: '\u2591',
    }, cliProgress.Presets.shades_grey);
    bar = multibar.create(uniqueEntries.length, 0, { status: 'Initializing...' });
  }

  const logMessage = (msg: string) => {
    if (multibar) {
      multibar.log(msg);
      multibar.update();
    } else if (!silent) {
      console.log(msg.trim());
    }
  };

  const CONCURRENCY = 4;
  let activeIndex = 0;

  const processEntry = async (uniqueEntry: UniqueSourceEntry) => {
    const existing = manifest.entries[uniqueEntry.sourceUrl];
    const displayName = `characters/images/${uniqueEntry.representativeName}`;
    const protectsPublishedAsset = syncingOnlyUnpublishedVersions && existing?.usages.some(
      (usage) => publishedVersions.has(usage.version),
    );

    if (protectsPublishedAsset) {
      nextManifest.entries[uniqueEntry.sourceUrl] = {
        ...existing,
        usages: uniqueEntry.usages,
      };
      skippedCount++;
      logMessage(`${pc.gray(`✔ [Skipped]  ${displayName} (published asset)`)}\n`);
      if (bar) {
        bar.increment(1, { status: `Syncing: ${uniqueEntry.representativeName}` });
      }
      return;
    }

    // 1. Quick manifest check
    if (!force && !verifyContent && hasReusableManifestEntry(
      uniqueEntry.sourceUrl,
      existing,
      variantConfigFingerprint,
      uniqueEntry.representativeName,
    )) {
      nextManifest.entries[uniqueEntry.sourceUrl] = {
        ...existing,
        usages: uniqueEntry.usages,
      };
      skippedCount++;
      logMessage(`${pc.gray(`✔ [Skipped]  ${displayName} (manifest match)`)}\n`);
      if (bar) {
        bar.increment(1, { status: `Syncing: ${uniqueEntry.representativeName}` });
      }
      return;
    }

    try {
      const source = await fetchImage(uniqueEntry.sourceUrl);
      const sourceHash = hashBuffer(source);

      // 2. Verification check after downloading
      if (
        !force
        && verifyContent
        && hasReusableManifestEntry(
          uniqueEntry.sourceUrl,
          existing,
          variantConfigFingerprint,
          uniqueEntry.representativeName,
        )
        && existing.sourceHash === sourceHash
      ) {
        nextManifest.entries[uniqueEntry.sourceUrl] = {
          ...existing,
          usages: uniqueEntry.usages,
        };
        skippedCount++;
        logMessage(`${pc.gray(`✔ [Skipped]  ${displayName} (content match)`)}\n`);
        if (bar) {
          bar.increment(1, { status: `Syncing: ${uniqueEntry.representativeName}` });
        }
        return;
      }

      // 3. Transformation & Upload
      const variants = await transformImageVariants(source);
      const usedKeys = usedVariantKeys(manifest, uniqueEntry.sourceUrl);
      const variantRecords = { ...existing?.variants } as Record<ImageAssetVariant, ImageAssetVariantRecord>;
      let totalSize = 0;

      for (const variant of ['portrait', 'thumb', 'og'] as const) {
        if (
          !force
          && existing?.sourceHash === sourceHash
          && (
            variant === 'og'
              ? existing.ogVariantConfigFingerprint === ogVariantConfigFingerprint
              : existing.variantConfigFingerprint === variantConfigFingerprint
          )
          && existing.variants[variant]?.url
          && isVariantRecordNamedFor(existing.variants[variant], uniqueEntry.representativeName, variant)
        ) {
          continue;
        }

        const output = variants[variant];
        const outputHash = hashBuffer(output.bytes);
        const ext = variant === 'og' ? 'jpg' : 'webp';
        const hash = selectHashPrefix(outputHash, (prefix) => (
          isVariantKeyCollision(buildImageAssetKey({
            name: uniqueEntry.representativeName,
            variant,
            hash: prefix,
            ext,
          }), existing?.variants[variant], outputHash, usedKeys)
        ));
        const key = buildImageAssetKey({
          name: uniqueEntry.representativeName,
          variant,
          hash,
          ext,
        });
        usedKeys.add(key);

        variantRecords[variant] = {
          key,
          url: buildImageAssetUrl(cdnBaseUrl, key),
          hash,
          outputHash,
          width: output.info.width,
          height: output.info.height,
          bytes: output.info.size,
        };
        totalSize += output.info.size;

        if (!dryRun) {
          await uploadObject({
            key,
            bytes: output.bytes,
            contentType: variant === 'og' ? 'image/jpeg' : 'image/webp',
            cacheControl: CACHE_CONTROL,
          });
        }
      }

      nextManifest.entries[uniqueEntry.sourceUrl] = {
        sourceUrl: uniqueEntry.sourceUrl,
        sourceHash,
        variantConfigFingerprint,
        ogVariantConfigFingerprint,
        usages: uniqueEntry.usages,
        variants: variantRecords,
      };

      if (dryRun) {
        logMessage(`${pc.yellow(`⚠ [Dry Run]  ${displayName} (${formatBytes(totalSize)})`)}\n`);
      } else {
        uploadedCount++;
        logMessage(`${pc.green(`↑ [Uploaded] ${displayName} (${formatBytes(totalSize)})`)}\n`);
      }
    } catch (error) {
      failedCount++;
      const errMsg = error instanceof Error ? error.message : String(error);
      failures.push(`${uniqueEntry.representativeName}: ${errMsg}`);
      logMessage(`${pc.red(`✗ [Failed]   ${displayName}: ${errMsg}`)}\n`);
    }

    if (bar) {
      bar.increment(1, { status: `Syncing: ${uniqueEntry.representativeName}` });
    }
  };

  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (activeIndex < uniqueEntries.length) {
      const currentIndex = activeIndex;
      activeIndex++;
      const uniqueEntry = uniqueEntries[currentIndex];
      if (!uniqueEntry) break;
      await processEntry(uniqueEntry);
    }
  });

  await Promise.all(workers);

  if (bar) {
    bar.update(uniqueEntries.length, { status: 'Done!' });
  }
  if (multibar) {
    multibar.stop();
  }

  if (!silent) {
    const elapsedSeconds = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log('\n' + pc.bold(pc.cyan('═'.repeat(50))));
    console.log(pc.bold(pc.cyan(' R2 Image Sync Summary')));
    console.log(pc.cyan('═'.repeat(50)));
    console.log(` Duration:  ${elapsedSeconds}s`);
    console.log(` Total:     ${uniqueEntries.length}`);
    console.log(` Uploaded:  ${pc.green(uploadedCount)}`);
    console.log(` Skipped:   ${pc.gray(skippedCount)}`);
    console.log(` Failed:    ${failedCount > 0 ? pc.red(failedCount) : '0'}`);
    console.log(pc.cyan('═'.repeat(50)) + '\n');
  }

  if (failures.length > 0) {
    throw new Error(`Failed to sync ${failures.length} image asset(s):\n${failures.join('\n')}`);
  }

  return sortManifest(nextManifest);
}

function sortManifest(manifest: ImageAssetManifest): ImageAssetManifest {
  return {
    ...manifest,
    entries: Object.fromEntries(
      Object.entries(manifest.entries).sort(([left], [right]) => left.localeCompare(right)),
    ),
  };
}

function sourcePathForVersion(version: ConcreteVersionKey): string {
  const { sourceFile } = getCatalogVersionRegistration(version);
  return catalogDataPath('data', 'catalog', 'versions', version, sourceFile);
}

function readJson(pathname: string): unknown {
  return JSON.parse(fs.readFileSync(pathname, 'utf8')) as unknown;
}

function readOptionalVersionedCharacterOverlay(pathname = catalogDataPath('data', 'catalog', 'character-overrides.json')) {
  if (!fs.existsSync(pathname)) return { all: {}, versions: {}, sourceImages: emptySourceImageOverrides(), textReplacements: {} };
  return parseVersionedCharacterOverlayMap(readJson(pathname), path.relative(catalogDataPackageRoot, pathname));
}

function getMvuStatusScript(source: unknown): string {
  const scripts = (source as RawSourceJson).data?.extensions?.regex_scripts;
  if (!Array.isArray(scripts)) {
    throw new Error('Missing data.extensions.regex_scripts');
  }

  const script = scripts.find((item) => item.scriptName === 'MVU状态栏');
  if (typeof script?.replaceString !== 'string') {
    throw new Error('Missing enabled MVU状态栏 replaceString');
  }

  return script.replaceString;
}

export function readSourceImageEntries(versions: readonly ConcreteVersionKey[] = REGISTERED_VERSION_KEYS): SourceImageEntry[] {
  const entries = new Map<string, SourceImageEntry>();
  const manualOverlays = readOptionalVersionedCharacterOverlay();
  const setEntry = (entry: SourceImageEntry) => {
    const sourceUrl = entry.sourceUrl.trim();
    if (!sourceUrl) return;
    entries.set(`${entry.version}\u0000${entry.name}\u0000${entry.portraitVariant}`, {
      ...entry,
      sourceUrl,
    });
  };

  for (const version of versions) {
    const source = readJson(sourcePathForVersion(version));
    const script = getMvuStatusScript(source);
    const imageMap = applySourceImageMapOverrides(
      extractImageMapFromDeclaration(script, 'charPortraits'),
      manualOverlays.sourceImages.images[version],
    );

    for (const [name, sourceUrl] of Object.entries(imageMap)) {
      setEntry({ version, name, portraitVariant: 'male', sourceUrl });
    }

    if (supportsPortraitVariantsForVersion(version)) {
      const femaleImageMap = applySourceImageMapOverrides(
        extractOptionalImageMapFromDeclaration(script, 'charPortraitsFemale'),
        manualOverlays.sourceImages.portraitVariants.female?.[version],
      );
      for (const [name, sourceUrl] of Object.entries(femaleImageMap)) {
        setEntry({ version, name, portraitVariant: 'female', sourceUrl });
      }
    }

    const overlays = resolveCharacterOverlaysForVersion({}, manualOverlays, version);
    for (const [name, overlay] of Object.entries(overlays)) {
      const sourceUrl = overlay.images?.[version]?.trim();
      if (sourceUrl) setEntry({ version, name, portraitVariant: 'male', sourceUrl });

      if (!supportsPortraitVariantsForVersion(version)) continue;
      const femaleSourceUrl = overlay.portraitVariants?.female?.[version]?.trim();
      if (femaleSourceUrl) setEntry({ version, name, portraitVariant: 'female', sourceUrl: femaleSourceUrl });
    }
  }

  return Array.from(entries.values());
}

function supportsPortraitVariantsForVersion(version: ConcreteVersionKey): boolean {
  return getCatalogVersionCapabilities(version).portraitVariants;
}

interface ImageAssetManifestV1 {
  generatedAt?: string;
  variantConfigFingerprint?: string;
  entries?: Record<string, {
    version: ConcreteVersionKey;
    name: string;
    sourceUrl: string;
    sourceHash: string;
    variantConfigFingerprint: string;
    variants: Record<ImageAssetVariant, ImageAssetVariantRecord>;
  }>;
}

interface ImageAssetManifestV2 {
  schemaVersion?: 2;
  generatedAt?: string;
  variantConfigFingerprint?: string;
  entries?: Record<string, {
    sourceUrl?: string;
    sourceHash?: string;
    variantConfigFingerprint?: string;
    ogVariantConfigFingerprint?: string;
    usages?: Array<Partial<ImageAssetUsage>>;
    variants?: ImageAssetManifestEntry['variants'];
  }>;
}

export function normalizeImageAssetUsage(value: Partial<ImageAssetUsage>): ImageAssetUsage | undefined {
  if (!REGISTERED_VERSION_KEYS.includes(value.version as ConcreteVersionKey)) return undefined;
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  if (!name) return undefined;
  return {
    version: value.version as ConcreteVersionKey,
    name,
    portraitVariant: normalizePortraitVariant(value.portraitVariant) ?? 'male',
  };
}

export function migrateManifestV1ToV3(v1: ImageAssetManifestV1): ImageAssetManifest {
  const v3: ImageAssetManifest = {
    schemaVersion: 3,
    generatedAt: v1.generatedAt || new Date().toISOString(),
    variantConfigFingerprint: v1.variantConfigFingerprint || createVariantConfigFingerprint(),
    entries: {},
  };

  if (v1.entries && typeof v1.entries === 'object') {
    for (const entry of Object.values(v1.entries)) {
      if (!entry || typeof entry !== 'object') continue;
      const sourceUrl = entry.sourceUrl;
      if (!sourceUrl) continue;

      const usage = normalizeImageAssetUsage({ version: entry.version, name: entry.name });
      if (!usage) continue;
      const existing = v3.entries[sourceUrl];
      if (existing) {
        existing.usages = mergeUsages(existing.usages, [usage]);
      } else {
        v3.entries[sourceUrl] = {
          sourceUrl,
          sourceHash: entry.sourceHash,
          variantConfigFingerprint: entry.variantConfigFingerprint,
          usages: [usage],
          variants: entry.variants,
        };
      }
    }
  }

  return v3;
}

export function migrateManifestV1ToV2(v1: ImageAssetManifestV1): ImageAssetManifest {
  return migrateManifestV1ToV3(v1);
}

function normalizeManifestV2OrV3(manifest: ImageAssetManifestV2): ImageAssetManifest {
  const entriesObj = manifest.entries && typeof manifest.entries === 'object' ? manifest.entries : {};
  const entries: ImageAssetManifest['entries'] = {};

  for (const [entryKey, entry] of Object.entries(entriesObj)) {
    if (!entry || typeof entry !== 'object' || !entry.variants?.portrait || !entry.variants?.thumb) continue;
    const sourceUrl = typeof entry.sourceUrl === 'string' && entry.sourceUrl.trim() ? entry.sourceUrl.trim() : entryKey;
    const usages = Array.isArray(entry.usages)
      ? entry.usages.map(normalizeImageAssetUsage).filter((usage): usage is ImageAssetUsage => Boolean(usage))
      : [];

    entries[sourceUrl] = {
      sourceUrl,
      sourceHash: typeof entry.sourceHash === 'string' ? entry.sourceHash : '',
      variantConfigFingerprint: typeof entry.variantConfigFingerprint === 'string'
        ? entry.variantConfigFingerprint
        : (manifest.variantConfigFingerprint || createVariantConfigFingerprint()),
      ...(typeof entry.ogVariantConfigFingerprint === 'string'
        ? { ogVariantConfigFingerprint: entry.ogVariantConfigFingerprint }
        : {}),
      usages: sortUsages(usages),
      variants: entry.variants,
    };
  }

  return {
    schemaVersion: 3,
    generatedAt: typeof manifest.generatedAt === 'string' ? manifest.generatedAt : new Date(0).toISOString(),
    variantConfigFingerprint: typeof manifest.variantConfigFingerprint === 'string'
      ? manifest.variantConfigFingerprint
      : createVariantConfigFingerprint(),
    entries,
  };
}

export function readImageAssetManifest(pathname = catalogDataPath('data', 'catalog', 'image-assets.json')): ImageAssetManifest {
  if (!fs.existsSync(pathname)) {
    return createImageAssetManifest();
  }

  const manifest = readJson(pathname) as { schemaVersion?: number; generatedAt?: string; variantConfigFingerprint?: string; entries?: unknown };
  if (manifest.schemaVersion === 1) {
    return migrateManifestV1ToV3(manifest as ImageAssetManifestV1);
  }

  return normalizeManifestV2OrV3(manifest as ImageAssetManifestV2);
}

export function writeImageAssetManifest(manifest: ImageAssetManifest, pathname = catalogDataPath('data', 'catalog', 'image-assets.json')): void {
  fs.mkdirSync(path.dirname(pathname), { recursive: true });
  fs.writeFileSync(pathname, `${JSON.stringify(sortManifest(manifest), null, 2)}\n`, 'utf8');
}

export function printHelp(): void {
  console.log(`
${pc.bold('Usage:')}
  pnpm sync:images:r2 [options]

${pc.bold('Options:')}
  --all                   Sync all registered versions (${REGISTERED_VERSION_KEYS.join(', ')})
  --version, --versions   Specify one or more versions to sync, comma-separated (e.g. --version v51)
  --force                 Force re-sync and re-upload all image variants
  --dry-run               Perform a dry run without uploading or updating the manifest
  --verify-content        Verify remote content hashes instead of using locally cached metadata
  -h, --help              Show this help message

${pc.bold('Examples:')}
  pnpm sync:images:r2 --version v51
  pnpm sync:images:r2 --versions v50,v51
  pnpm sync:images:r2 --all --dry-run
`);
}

function parseVersions(value: string | undefined): ConcreteVersionKey[] {
  if (!value) {
    throw new Error('No versions specified');
  }
  const versions = value.split(',').map((item) => item.trim()).filter(Boolean);
  if (versions.length === 0) {
    throw new Error('No versions specified');
  }
  for (const version of versions) {
    if (!REGISTERED_VERSION_KEYS.includes(version as ConcreteVersionKey)) {
      throw new Error(`Invalid version: ${version}`);
    }
  }
  return versions as ConcreteVersionKey[];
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
    const arg = argv[index];
    if (arg === '--force') {
      args.force = true;
    } else if (arg === '--dry-run') {
      args.dryRun = true;
    } else if (arg === '--verify-content') {
      args.verifyContent = true;
    } else if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else if (arg === '--all') {
      args.all = true;
    } else if (arg === '--versions' || arg === '--version') {
      index += 1;
      if (argv[index] === undefined) {
        throw new Error(`Missing value for ${arg}`);
      }
      args.versions = parseVersions(argv[index]);
      hasVersionsOption = true;
    } else if (arg.startsWith('--versions=')) {
      args.versions = parseVersions(arg.slice('--versions='.length));
      hasVersionsOption = true;
    } else if (arg.startsWith('--version=')) {
      args.versions = parseVersions(arg.slice('--version='.length));
      hasVersionsOption = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (args.help) {
    return args;
  }

  if (args.all && hasVersionsOption) {
    throw new Error('Cannot specify both --all and --version/--versions');
  }

  if (!args.all && !hasVersionsOption) {
    throw new Error('You must specify either --all or --version/--versions to sync image assets.');
  }

  if (args.all) {
    args.versions = [...REGISTERED_VERSION_KEYS];
  }

  return args;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    if (error instanceof Error) {
      console.error(pc.red(`Error: ${error.message}`));
      printHelp();
      process.exitCode = 1;
      return;
    }
    throw error;
  }

  if (args.help) {
    printHelp();
    return;
  }

  const manifestPath = catalogDataPath('data', 'catalog', 'image-assets.json');
  const manifest = readImageAssetManifest(manifestPath);
  const entries = readSourceImageEntries(args.versions);
  const nextManifest = await syncImageAssets({
    entries,
    manifest,
    force: args.force,
    dryRun: args.dryRun,
    verifyContent: args.verifyContent,
  });

  if (!args.dryRun) {
    writeImageAssetManifest(nextManifest, manifestPath);
  }

  const syncedCount = Object.keys(nextManifest.entries).length;
  console.log(`[sync:images:r2] ${args.dryRun ? 'dry run: ' : ''}${syncedCount} manifest entries`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
