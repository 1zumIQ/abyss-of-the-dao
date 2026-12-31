import 'server-only';

import { Buffer } from 'node:buffer';
import { isSafeWorkshopMarkdownExternalLink } from '@daoyuan/domain/dymod/markdown-link-policy';
import { workshopDymodPackageReleaseRootAssetIds } from '@daoyuan/domain/dymod/release-root-policy';
import { canonicalizeJson, canonicalJsonByteLength } from '@daoyuan/schema/canonical-json';
import * as z from 'zod';

import { buildWorkshopDymodReleaseAssetPathnameV2 } from '@daoyuan/content/workshop-identity/release-object-pathname';
import { WORKSHOP_PUBLIC_BLOB_ORIGIN_MAX_BYTES } from '@daoyuan/domain/assets';
import { dymodArchiveContainerByteLength } from '@daoyuan/domain/dymod/archive-profile';
import { DYMOD_ARCHIVE_WRITER_PROFILE } from '@daoyuan/domain/dymod/build-profile';
import {
  WORKSHOP_DYMOD_KEY_ID_MAX_BYTES,
  workshopReleaseImagesWithinLimits,
  type WorkshopReleaseDocument,
} from '@daoyuan/domain/dymod/contracts';
import {
  isNormalizedImageBlobId,
} from '@daoyuan/domain/normalized-image';
import {
  tryResolvePackageResourceReference,
  WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH,
} from '@daoyuan/domain/mod-content';
import { normalizedTextSchema, compareBinaryText } from '@daoyuan/schema/text';
import {
  lowerWorkshopEntryOrdering,
  lowestWorkshopEntryContentVersion,
  mapWorkshopEntryPatchImages,
  replacementImagePatch,
  workshopEntryContentVersionHasOperations,
  workshopEntryOrders,
  isExactWorkshopOrder,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryContentSchemaAt,
} from '@daoyuan/domain/entry-content';
import { workshopReplacementDocument, type WorkshopEntryPatch } from '@daoyuan/domain/entry-patch';
import {
  isWorkshopEntityEntry,
  isWorkshopReplacementEntry,
  requireNativeWorkshopEntry,
  type WorkshopAddedEntry,
  workshopEntryArchivePath,
  workshopEntryDefaultEnabled,
} from '@daoyuan/domain/entry-content/facts';
import { lowerDownlevelExactly } from '@daoyuan/schema/versioned-envelope';
import {
  transformCssResourceReferences,
  transformMarkdownResourceReferences,
} from '@daoyuan/domain/resource-references';
import { ResourceReferenceRewriteError } from '@daoyuan/domain/resource-references/contracts';
import {
  DYMOD_CONTENT_COMPILER_PROFILE_V4,
  dymodContentCompilerProfileSchema,
  type DymodContentCompilerProfile,
  type DymodContentCompilerProfileV4,
} from '@daoyuan/domain/dymod/content-compiler-profile';
import {
  createDymodPayloadSizeCheck,
  DymodContentCompilerError,
  dymodPayloadFileByteLimit,
  type DymodLimitExcess,
} from '@daoyuan/domain/dymod/payload-limits';
import {
  dymodManifestPayloadSourceDownlevelFromV4,
  dymodManifestPayloadSourceDownlevelV2,
  parseDymodManifestSource,
  provisionalDymodManifest,
  readBackDymodManifestPayloadSource,
  readDymodManifestPayloadSource,
  type DymodManifestWire,
  type DymodManifestPayloadSourceDownlevel,
} from '@daoyuan/domain/dymod/manifest-wire';
import { manifestPayloadSchemaV1 } from '@daoyuan/domain/mod-content/manifest';
import {
  submissionContentDataSchema,
  type SubmissionContentData,
} from '@daoyuan/domain/submission/content';

const README_PATH = 'README.md';
/** Every SHA-256 digest has this length; measurement hashes nothing. */
const UNMEASURED_SHA256 = '0'.repeat(64);
/** Every package record ID has this length. */
const MEASURED_PACKAGE_RECORD_ID = '00000000-0000-7000-8000-000000000000';
const UTF8_ENCODER = new TextEncoder();

const verifiedPublicBlobsSchemaV1 = manifestPayloadSchemaV1.shape.blobs;

/** The last check of the content before it is signed, whatever its caller has already parsed. */
const compileDymodContentInputSchema = z.strictObject({
  submissionContent: submissionContentDataSchema,
  verifiedPublicBlobs: verifiedPublicBlobsSchemaV1,
});

export type CompileDymodContentInput = z.input<
  typeof compileDymodContentInputSchema
>;

type CompileDymodContentOptions = Readonly<{
  /** Frozen by ReleasePublication and reused unchanged by every retry. */
  profile?: DymodContentCompilerProfile;
  /** Historical output selected from verified frozen wire evidence. */
  manifestVersion?: DymodManifestWire['schemaVersion'];
}>;

type CompiledDymodContentFile = Readonly<{
  path: string;
  bytes: Uint8Array;
}>;

type PublishedEntry = WorkshopReleaseDocument['entries'][string];

export type CompiledDymodContent = Readonly<{
  files: readonly CompiledDymodContentFile[];
  entries: Readonly<Record<string, Readonly<PublishedEntry>>>;
  readme: string | null;
  styles: Readonly<Record<string, string>>;
}> & ReturnType<typeof parseDymodManifestSource>;

type VerifiedPublicBlob = z.infer<typeof verifiedPublicBlobsSchemaV1>[number];

type ResolvedAsset = Readonly<{
  assetId: string;
  url: string;
}>;

function sortedEntries<Value>(record: Readonly<Record<string, Value>>): [string, Value][] {
  return Object.entries(record).sort(([left], [right]) => compareBinaryText(left, right));
}

function sortedRecord<Value>(record: Readonly<Record<string, Value>>): Record<string, Value> {
  return Object.fromEntries(sortedEntries(record));
}

function assertOrdering(content: SubmissionContentData): void {
  for (const [key, { entryIds }] of workshopEntryOrders(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, content.entries)) {
    if (!isExactWorkshopOrder(content.ordering[key], entryIds)) throw new DymodContentCompilerError('ORDERING_INVALID');
  }
  // The submission schema already ties openingPresetOrder to its presets.
  if (!isExactWorkshopOrder(content.ordering.styleOrder, Object.keys(content.styles))) {
    throw new DymodContentCompilerError('ORDERING_INVALID');
  }
}

function samePublicMetadata(
  asset: SubmissionContentData['assets'][string],
  blob: VerifiedPublicBlob,
): boolean {
  return asset.blobId === blob.blobId
    && asset.source.blobId === blob.blobId
    && asset.source.sha256 === blob.sha256
    && asset.source.mimeType === blob.mimeType
    && asset.source.width === blob.width
    && asset.source.height === blob.height
    && asset.source.byteLength === blob.byteLength;
}

function buildAssetClosure(
  content: SubmissionContentData,
  publicBlobs: readonly VerifiedPublicBlob[],
): Readonly<{
  assetsById: ReadonlyMap<string, ResolvedAsset>;
  assetsByPath: ReadonlyMap<string, ResolvedAsset>;
  blobsById: ReadonlyMap<string, VerifiedPublicBlob>;
}> {
  const blobsById = new Map<string, VerifiedPublicBlob>();
  const blobUrls = new Set<string>();
  const blobHashes = new Set<string>();
  for (const blob of publicBlobs) {
    if (
      blobsById.has(blob.blobId)
      || blobUrls.has(blob.url)
      || blobHashes.has(blob.sha256)
      || !isNormalizedImageBlobId(blob)
      || !normalizedTextSchema.safeParse(blob.url).success
    ) {
      throw new DymodContentCompilerError('PUBLIC_BLOB_CLOSURE_INVALID');
    }
    blobsById.set(blob.blobId, blob);
    blobUrls.add(blob.url);
    blobHashes.add(blob.sha256);
  }

  const assetsById = new Map<string, ResolvedAsset>();
  const assetsByPath = new Map<string, ResolvedAsset>();
  const assetBlobIds = new Set<string>();
  for (const [assetId, asset] of sortedEntries(content.assets)) {
    const blob = blobsById.get(asset.blobId);
    if (
      assetsByPath.has(asset.path)
      || assetBlobIds.has(asset.blobId)
      || blob === undefined
      || !samePublicMetadata(asset, blob)
    ) {
      throw new DymodContentCompilerError('ASSET_CLOSURE_INVALID');
    }
    const resolved = Object.freeze({ assetId, url: blob.url });
    assetsById.set(assetId, resolved);
    assetsByPath.set(asset.path, resolved);
    assetBlobIds.add(asset.blobId);
  }

  if (
    blobsById.size !== Object.keys(content.assets).length
    || [...blobsById].some(([blobId]) => !assetBlobIds.has(blobId))
  ) {
    throw new DymodContentCompilerError('PUBLIC_BLOB_CLOSURE_INVALID');
  }

  return Object.freeze({ assetsById, assetsByPath, blobsById });
}

function resolveAssetDestination(
  sourcePath: string,
  destination: string,
  assetsByPath: ReadonlyMap<string, ResolvedAsset>,
): ResolvedAsset {
  // A path-policy failure is null and maps to the stable compiler code below;
  // any other failure is a defect, which the calling compiler step keeps as the cause.
  const targetPath = tryResolvePackageResourceReference(sourcePath, destination);
  const asset = targetPath === null ? undefined : assetsByPath.get(targetPath);
  if (asset !== undefined) return asset;
  throw new DymodContentCompilerError('RESOURCE_REFERENCE_INVALID');
}

function compilePackageMarkdown(
  source: string,
  assetsByPath: ReadonlyMap<string, ResolvedAsset>,
  referencedAssetIds: Set<string>,
  maxBytes: number,
  rawHtmlErrorCode?: 'README_RAW_HTML_FORBIDDEN',
): string {
  try {
    const compiled = transformMarkdownResourceReferences({
      source,
      maxBytes,
      onRawHtml() {
        if (rawHtmlErrorCode !== undefined) throw new DymodContentCompilerError(rawHtmlErrorCode);
      },
      transformDestination(destination, kind) {
        if (kind === 'link' && isSafeWorkshopMarkdownExternalLink(destination)) return null;
        const asset = resolveAssetDestination(
          WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH,
          destination,
          assetsByPath,
        );
        referencedAssetIds.add(asset.assetId);
        return asset.url;
      },
    }).source;
    return normalizedTextSchema.parse(compiled);
  } catch (error) {
    if (error instanceof DymodContentCompilerError) throw error;
    if (error instanceof ResourceReferenceRewriteError && error.code === 'RESOURCE_SIZE_EXCEEDED') {
      throw new DymodContentCompilerError('CONTENT_LIMIT_EXCEEDED', { cause: error });
    }
    throw new DymodContentCompilerError('RESOURCE_REFERENCE_INVALID', { cause: error });
  }
}

function compileCss(
  sourcePath: string,
  source: string,
  assetsByPath: ReadonlyMap<string, ResolvedAsset>,
  referencedAssetIds: Set<string>,
  maxBytes: number,
): string {
  try {
    const compiled = transformCssResourceReferences({
      source,
      forPublication: true,
      maxBytes,
      transformDestination(destination) {
        const asset = resolveAssetDestination(sourcePath, destination, assetsByPath);
        referencedAssetIds.add(asset.assetId);
        return asset.url;
      },
    }).source;
    return normalizedTextSchema.parse(compiled);
  } catch (error) {
    if (error instanceof DymodContentCompilerError) throw error;
    if (error instanceof ResourceReferenceRewriteError) {
      if (error.code === 'CSS_IMPORT_FORBIDDEN') {
        throw new DymodContentCompilerError(error.code, { cause: error });
      }
      if (error.code === 'RESOURCE_SIZE_EXCEEDED') {
        throw new DymodContentCompilerError('CONTENT_LIMIT_EXCEEDED', { cause: error });
      }
      throw new DymodContentCompilerError('RESOURCE_REFERENCE_INVALID', { cause: error });
    }
    throw new DymodContentCompilerError('RESOURCE_REFERENCE_INVALID', { cause: error });
  }
}

/**
 * The published patch of a replacement: every image naming one of the
 * declaring package's assets takes that asset's published URL, as an added
 * entity's images do. Images the target already published keep their owner's
 * URL, and every other value is signed as authored: patched text is not
 * Markdown the package compiles, so it cannot name a package resource.
 */
function compileEntryPatch(
  patch: Readonly<WorkshopEntryPatch>,
  assetsById: ReadonlyMap<string, ResolvedAsset>,
  referencedAssetIds: Set<string>,
): WorkshopEntryPatch {
  const publishedPath = (path: string) => path.replace(/^\/images\/(\d+)\/assetId$/u, '/images/$1/url');
  return mapWorkshopEntryPatchImages(patch, (image) => {
    const { assetId, ...published } = image;
    if (typeof assetId !== 'string') return image;
    const asset = assetsById.get(assetId);
    if (asset === undefined) throw new DymodContentCompilerError('ASSET_CLOSURE_INVALID');
    referencedAssetIds.add(assetId);
    return { url: asset.url, ...published };
  }).map(operation => {
    if ('value' in operation) return operation;
    const path = publishedPath(operation.path);
    return 'from' in operation ? { ...operation, path, from: publishedPath(operation.from) } : { ...operation, path };
  });
}

function compileAddition(
  entry: WorkshopAddedEntry<SubmissionContentData['entries'][string]>,
  assetsById: ReadonlyMap<string, ResolvedAsset>,
  assetsByPath: ReadonlyMap<string, ResolvedAsset>,
  referencedAssetIds: Set<string>,
  maxBytes: number,
): WorkshopAddedEntry<PublishedEntry> {
  // The compiler signs native bodies; a resource reference is a caller error.
  requireNativeWorkshopEntry(entry, 'The Dymod content compiler');
  // Only entity bodies own package resources; other bodies are signed verbatim.
  const defaultEnabled = workshopEntryDefaultEnabled(entry);
  if (!isWorkshopEntityEntry(entry)) return { ...entry, defaultEnabled };

  try {
    const compiledContent = compilePackageMarkdown(
      entry.content.worldbook.content,
      assetsByPath,
      referencedAssetIds,
      maxBytes,
    );
    const content = workshopEntryContentSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'published', entry.type).parse({
      ...entry.content,
      worldbook: { ...entry.content.worldbook, content: compiledContent },
      images: entry.content.images.map(({ assetId, ...metadata }) => {
        const asset = assetsById.get(assetId);
        if (asset === undefined) throw new DymodContentCompilerError('ASSET_CLOSURE_INVALID');
        referencedAssetIds.add(assetId);
        return { url: asset.url, ...metadata };
      }),
    });
    return { ...entry, defaultEnabled, content };
  } catch (error) {
    if (error instanceof DymodContentCompilerError) throw error;
    throw new DymodContentCompilerError('ASSET_CLOSURE_INVALID', { cause: error });
  }
}

/**
 * Purely projects one immutable SubmissionContent snapshot and its already
 * verified public Blob metadata into the deterministic inputs consumed by the
 * signer/archive builder. It performs no database, Blob, Workflow, hashing,
 * signing, or ZIP work.
 */
function compileContent(rawInput: CompileDymodContentInput, manifestVersion: 3 | 4): Extract<CompiledDymodContent, { manifestVersion: 3 | 4 }>;
function compileContent(rawInput: CompileDymodContentInput, manifestVersion: DymodManifestWire['schemaVersion']): CompiledDymodContent;
function compileContent(rawInput: CompileDymodContentInput, manifestVersion: 4, mode: 'measure'): readonly DymodLimitExcess[];
function compileContent(
  rawInput: CompileDymodContentInput,
  manifestVersion: DymodManifestWire['schemaVersion'],
  mode: 'build' | 'measure' = 'build',
): CompiledDymodContent | readonly DymodLimitExcess[] {
  const parsed = compileDymodContentInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new DymodContentCompilerError('INPUT_INVALID', { cause: parsed.error });
  }
  const { submissionContent: content, verifiedPublicBlobs } = parsed.data;
  if (!workshopReleaseImagesWithinLimits(verifiedPublicBlobs)) throw new DymodContentCompilerError('CONTENT_LIMIT_EXCEEDED');
  assertOrdering(content);
  if (manifestVersion === 1 && (Object.keys(content.openingPresets).length !== 0
    || content.ordering.openingPresetOrder.length !== 0)) {
    throw new DymodContentCompilerError('INPUT_INVALID');
  }
  // Historical manifests hold only entry-content 1; only frozen v1/v2 replays use them.
  const contentVersion = lowestWorkshopEntryContentVersion(Object.values(content.entries));
  if (manifestVersion < 3 && contentVersion !== 1) {
    throw new DymodContentCompilerError('INPUT_INVALID');
  }

  const { assetsById, assetsByPath } = buildAssetClosure(content, verifiedPublicBlobs);
  const referencedAssetIds = new Set(
    workshopDymodPackageReleaseRootAssetIds(content.assets),
  );
  const files: CompiledDymodContentFile[] = [];
  // Validation uses the same transformed files, manifest and budgets as the
  // writer. It measures each file in place without retaining a second copy of
  // the archive, and past a file's own limit, to report the size to reduce.
  const { limits } = DYMOD_ARCHIVE_WRITER_PROFILE;
  const excesses = new Map<string, DymodLimitExcess>();
  const measuredFiles: DymodManifestWire['payload']['files'] = [];
  const checkFile = mode === 'measure'
    ? createDymodPayloadSizeCheck(excess => excesses.set(excess.budget === 'file' ? excess.path : excess.budget, excess))
    : createDymodPayloadSizeCheck();
  const expansionLimit = (path: string) => mode === 'measure' ? limits.maxPayloadFileBytes : dymodPayloadFileByteLimit(path);
  const appendFile = (path: string, value: string | object) => {
    let bytes: Uint8Array | undefined;
    let byteLength: number;
    try {
      if (mode === 'measure') {
        byteLength = typeof value === 'string' ? Buffer.byteLength(value) : canonicalJsonByteLength(value);
      } else {
        bytes = UTF8_ENCODER.encode(typeof value === 'string' ? value : canonicalizeJson(value));
        byteLength = bytes.byteLength;
      }
    } catch (error) {
      throw new DymodContentCompilerError('CONTENT_SERIALIZATION_FAILED', { cause: error });
    }
    checkFile(path, byteLength);
    if (bytes) files.push(Object.freeze({ path, bytes }));
    else measuredFiles.push({ path, sha256: UNMEASURED_SHA256, byteLength });
  };
  const entries: Record<string, PublishedEntry> = {};
  const styles: Record<string, string> = {};
  const entryIndexes: Record<string, unknown> = {};
  // Manifest v3 and v4 sign the canonical entry-content tag; an index entry
  // states its operation exactly when that version has operations.
  const operations = workshopEntryContentVersionHasOperations(contentVersion);

  for (const [entryId, entry] of sortedEntries(content.entries)) {
    const path = workshopEntryArchivePath(entry.type, entryId);
    if (isWorkshopReplacementEntry(entry)) {
      const patch = replacementImagePatch(entry.type, entry);
      const published = patch
        ? { ...entry, patch: compileEntryPatch(patch, assetsById, referencedAssetIds) }
        : entry;
      appendFile(path, workshopReplacementDocument(published));
      if (mode === 'build') entries[entryId] = Object.freeze(published);
      entryIndexes[entryId] = { type: entry.type, operation: 'replace', path };
      continue;
    }
    const addition = compileAddition(
      entry,
      assetsById,
      assetsByPath,
      referencedAssetIds,
      expansionLimit(path),
    );
    appendFile(path, addition.content);
    if (mode === 'build') entries[entryId] = Object.freeze(addition);
    entryIndexes[entryId] = {
      type: entry.type,
      ...(operations ? { operation: 'add' } : {}),
      path,
      defaultEnabled: addition.defaultEnabled,
    };
  }

  let readme: string | null = null;
  if (content.readme !== null) {
    readme = compilePackageMarkdown(
      content.readme,
      assetsByPath,
      referencedAssetIds,
      expansionLimit(README_PATH),
      'README_RAW_HTML_FORBIDDEN',
    );
    appendFile(README_PATH, readme);
  }

  for (const [path, source] of sortedEntries(content.styles)) {
    const publishedSource = compileCss(path, source, assetsByPath, referencedAssetIds, expansionLimit(path));
    appendFile(path, publishedSource);
    if (mode === 'build') styles[path] = publishedSource;
  }

  if (
    referencedAssetIds.size !== Object.keys(content.assets).length
    || [...referencedAssetIds].some((assetId) => !(assetId in content.assets))
  ) {
    throw new DymodContentCompilerError('ASSET_CLOSURE_INVALID');
  }

  // Manifest v3 and v4 sign that version's orderings; frozen v1/v2 replays
  // keep their shipped projection.
  const payloadSource = {
    package: content.package,
    dependencies: sortedRecord(content.dependencies),
    conflicts: sortedRecord(content.conflicts),
    ...(manifestVersion >= 3 ? { contentVersion } : {}),
    entries: entryIndexes,
    ...(manifestVersion !== 1 ? { openingPresets: sortedRecord(content.openingPresets) } : {}),
    ordering: manifestVersion >= 3
      ? lowerWorkshopEntryOrdering(
        Object.fromEntries(Object.entries(content.ordering).map(([key, order]) => [key, [...order]])),
        contentVersion,
      )
      : {
        worldbookOrder: [...content.ordering.worldbookOrder],
        regexOrder: [...content.ordering.regexOrder],
        styleOrder: [...content.ordering.styleOrder],
        ...(manifestVersion !== 1 ? { openingPresetOrder: [...content.ordering.openingPresetOrder] } : {}),
      },
    assets: Object.fromEntries(sortedEntries(content.assets).map(([assetId, asset]) => [
      assetId,
      { label: asset.label, path: asset.path, blobId: asset.blobId },
    ])),
    blobs: [...verifiedPublicBlobs].sort((left, right) => (
      compareBinaryText(left.blobId, right.blobId)
    )),
  };
  if (mode === 'measure') {
    const manifestBytes = canonicalJsonByteLength(provisionalDymodManifest(
      manifestVersion,
      payloadSource,
      measuredFiles,
      'k'.repeat(WORKSHOP_DYMOD_KEY_ID_MAX_BYTES),
    ));
    const contentBytes = measuredFiles.reduce((sum, file) => sum + file.byteLength, manifestBytes);
    const artifactBytes = contentBytes
      + dymodArchiveContainerByteLength(['manifest.json', ...measuredFiles.map(({ path }) => path)]);
    if (manifestBytes > limits.maxManifestBytes) {
      excesses.set('manifest', { budget: 'manifest', used: manifestBytes, limit: limits.maxManifestBytes });
    }
    if (contentBytes > limits.maxTotalUncompressedBytes) {
      excesses.set('archive', { budget: 'archive', used: contentBytes, limit: limits.maxTotalUncompressedBytes });
    } else if (artifactBytes > limits.maxArtifactBytes) {
      excesses.set('archive', { budget: 'archive', used: artifactBytes, limit: limits.maxArtifactBytes });
    }
    return [...excesses.values()];
  }

  files.sort((left, right) => compareBinaryText(left.path, right.path));
  const projection = parseDymodManifestSource(manifestVersion, payloadSource);
  return Object.freeze({
    ...projection,
    files: Object.freeze(files),
    entries: Object.freeze(entries),
    readme,
    styles: Object.freeze(styles),
  });
}

function resolveContentCompilerProfile(
  profile: unknown,
): DymodContentCompilerProfile {
  const parsed = dymodContentCompilerProfileSchema.safeParse(profile);
  if (!parsed.success) {
    throw new DymodContentCompilerError(
      'CONTENT_COMPILER_PROFILE_UNSUPPORTED',
      { cause: parsed.error },
    );
  }
  return parsed.data;
}

/**
 * Profiles from v3 compile their own Manifest version and emit the lowest
 * registered version that represents it exactly. Profile v3 lowers to v2 for
 * entry-content 1; profile v4, whose images are package-keyed, lowers to v2 or
 * v3 when the release publishes no image. Sealed replay passes the recorded
 * version, which must still represent it exactly.
 */
function compileTaggedProfile<Current extends 3 | 4>(
  rawInput: CompileDymodContentInput,
  current: Current,
  downlevels: readonly DymodManifestPayloadSourceDownlevel[],
  recorded: number | undefined,
): CompiledDymodContent {
  const compiled = compileContent(rawInput, current);
  if (recorded === current) return compiled;
  const source = compiled.manifestPayloadSource;
  // compileContent already parsed this source. Only down-level candidates need decoding.
  const reference = readDymodManifestPayloadSource(source);
  for (const version of downlevels) {
    if (recorded !== undefined && version.schemaVersion !== recorded) continue;
    const lowered = lowerDownlevelExactly(version, source, readBackDymodManifestPayloadSource, reference);
    if (!lowered.success) continue;
    return Object.freeze({
      ...compiled,
      manifestVersion: version.schemaVersion,
      manifestPayloadSource: Object.freeze(lowered.data),
    }) as CompiledDymodContent;
  }
  if (recorded !== undefined) throw new DymodContentCompilerError('INPUT_INVALID');
  return compiled;
}

/**
 * Dispatches through the exact compiler profile frozen by ReleasePublication.
 * Direct callers use current output. Publication supplies its frozen profile
 * and historical wire evidence; a current profile cannot request old output.
 */
export function compileDymodContent(
  rawInput: CompileDymodContentInput,
  options?: Readonly<{ profile?: DymodContentCompilerProfileV4; manifestVersion?: 2 | 3 | 4 }>,
): Extract<CompiledDymodContent, { manifestVersion: 2 | 3 | 4 }>;
export function compileDymodContent(rawInput: CompileDymodContentInput, options: CompileDymodContentOptions): CompiledDymodContent;
export function compileDymodContent(
  rawInput: CompileDymodContentInput,
  options: CompileDymodContentOptions = {},
): CompiledDymodContent {
  const profile = resolveContentCompilerProfile(
    options.profile ?? DYMOD_CONTENT_COMPILER_PROFILE_V4,
  );
  const { manifestVersion } = options;
  if (profile.schemaVersion === 4) {
    if (manifestVersion === 1) throw new DymodContentCompilerError('CONTENT_COMPILER_PROFILE_UNSUPPORTED');
    return compileTaggedProfile(rawInput, 4, dymodManifestPayloadSourceDownlevelFromV4, manifestVersion);
  }
  // Only profile v4 names images by package-shared pathnames, in Manifest v4.
  if (manifestVersion === 4) throw new DymodContentCompilerError('CONTENT_COMPILER_PROFILE_UNSUPPORTED');
  if (profile.schemaVersion === 3) {
    if (manifestVersion === 1) throw new DymodContentCompilerError('CONTENT_COMPILER_PROFILE_UNSUPPORTED');
    return compileTaggedProfile(rawInput, 3, [dymodManifestPayloadSourceDownlevelV2], manifestVersion);
  }
  // Profile v1 produced Manifest v1 and v2; profile v2 produced Manifest v2.
  const version = manifestVersion ?? profile.schemaVersion;
  if (version === 3 || (profile.schemaVersion === 2 && version !== 2)) {
    throw new DymodContentCompilerError('CONTENT_COMPILER_PROFILE_UNSUPPORTED');
  }
  return compileContent(rawInput, version);
}

/** A release image URL of the greatest length a configured store and any package give it. */
function longestReleaseImageUrl(sha256: string): string {
  const origin = 'https://'.padEnd(WORKSHOP_PUBLIC_BLOB_ORIGIN_MAX_BYTES, 'x');
  return `${origin}/${buildWorkshopDymodReleaseAssetPathnameV2({ packageRecordId: MEASURED_PACKAGE_RECORD_ID, sha256 })}`;
}

/**
 * The writer limits that unpublished content exceeds. It is compiled exactly
 * as publication will compile it, with the longest image URLs and key ID a
 * release can have and before any down-level manifest drops fields, so content
 * without an excess cannot fail the archive build on size. Null means that
 * compilation stopped for another reason, including the release image limits,
 * which the rule that owns it reports.
 */
export function measureDymodContentExcess(submissionContent: SubmissionContentData): readonly DymodLimitExcess[] | null {
  const verifiedPublicBlobs = Object.values(submissionContent.assets).map(({ source }) => ({
    blobId: source.blobId,
    url: longestReleaseImageUrl(source.sha256),
    sha256: source.sha256,
    mimeType: source.mimeType,
    width: source.width,
    height: source.height,
    byteLength: source.byteLength,
  }));
  if (!workshopReleaseImagesWithinLimits(verifiedPublicBlobs)) return null;
  try {
    return compileContent({ submissionContent, verifiedPublicBlobs }, DYMOD_CONTENT_COMPILER_PROFILE_V4.schemaVersion, 'measure');
  } catch (error) {
    if (!(error instanceof DymodContentCompilerError) || error.code !== 'CONTENT_LIMIT_EXCEEDED') return null;
    // The image links of one file alone expand past the payload; measuring stopped there.
    const { maxPayloadFileBytes: limit } = DYMOD_ARCHIVE_WRITER_PROFILE.limits;
    return [{ budget: 'payload', used: limit + 1, limit }];
  }
}
