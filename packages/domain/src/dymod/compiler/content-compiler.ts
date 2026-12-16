import 'server-only';

import { isSafeWorkshopMarkdownExternalLink } from '@daoyuan/domain/dymod/markdown-link-policy';
import { workshopDymodPackageReleaseRootAssetIds } from '@daoyuan/domain/dymod/release-root-policy';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import {
  WORKSHOP_PUBLIC_BLOB_URL_MAX_BYTES,
} from '@daoyuan/domain/assets';
import { WORKSHOP_DYMOD_LIMITS, workshopDymodManifestPayloadSchemaV2, workshopDymodManifestPayloadSchemaV3, workshopDymodManifestPayloadSchemaV4 } from '@daoyuan/domain/dymod/contracts';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  isNormalizedImageBlobId,
} from '@daoyuan/domain/normalized-image';
import {
  projectPublishedWorldbookEntityV1,
  tryResolvePackageResourceReference,
  WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH,
} from '@daoyuan/domain/mod-content';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import {
  lowerWorkshopEntryOrdering,
  lowestWorkshopEntryContentVersion,
  mapWorkshopEntryPatchImages,
  workshopEntryContentVersionHasOperations,
  workshopEntryOrderingKeysAt,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
} from '@daoyuan/domain/entry-content';
import type { WorkshopEntryPatch, WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import {
  isWorkshopEntityEntry,
  isWorkshopEntityEntryKind,
  isWorkshopReplacementEntry,
  requireNativeWorkshopEntry,
  workshopEntryArchivePath,
  workshopEntryDefaultEnabled,
  workshopEntryOrderingKey,
} from '@daoyuan/domain/entry-content/facts';
import { lowerDownlevelExactly, lowestRepresentableDownlevel } from '@daoyuan/schema/versioned-envelope';
import {
  inspectCssResourceReferences,
  inspectMarkdownResourceReferences,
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
} from '@daoyuan/domain/dymod/payload-limits';
import {
  dymodManifestPayloadSourceDownlevelFromV4,
  dymodManifestPayloadSourceDownlevelV2,
  dymodManifestPayloadSourceSchemaV1,
  dymodManifestPayloadSourceSchemaV2,
  dymodManifestPayloadSourceSchemaV3,
  dymodManifestPayloadSourceSchemaV4,
  readBackDymodManifestPayloadSource,
  type DymodEntryDocumentV1,
} from '@daoyuan/domain/dymod/manifest-wire';
import { manifestPayloadSchemaV1 } from '@daoyuan/domain/mod-content/manifest';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import {
  submissionContentDataSchemaV1,
  submissionContentDataSchemaV2,
  submissionContentDataSchema,
  legacySubmissionContentCodecV3,
  type SubmissionContentData,
} from '@daoyuan/domain/submission/content';

const README_PATH = 'README.md';
const UTF8_ENCODER = new TextEncoder();

const verifiedPublicBlobsSchemaV1 = manifestPayloadSchemaV1.shape.blobs;

const compileDymodContentInputSchema = z.strictObject({
  submissionContent: z.union([
    submissionContentDataSchema,
    submissionContentDataSchemaV2.transform((data) => legacySubmissionContentCodecV3.decode({ schemaVersion: 2, data }).data),
    submissionContentDataSchemaV1.extend({ openingPresets: z.never().optional() }).transform((data) => legacySubmissionContentCodecV3.decode({ schemaVersion: 1, data }).data),
  ]),
  verifiedPublicBlobs: verifiedPublicBlobsSchemaV1,
});

export type CompileDymodContentInput = z.input<
  typeof compileDymodContentInputSchema
>;

type CompileDymodContentOptions = Readonly<{
  /** Frozen by ReleasePublication and reused unchanged by every retry. */
  profile?: DymodContentCompilerProfile;
  /** Historical output selected from verified frozen wire evidence. */
  manifestVersion?: 1 | 2 | 3 | 4;
}>;

type CompiledDymodContentFile = Readonly<{
  path: string;
  bytes: Uint8Array;
}>;

type CompiledDymodPublishedEntry = Readonly<{
  type: SubmissionContentData['entries'][string]['type'];
  operation: 'add';
  defaultEnabled: boolean;
  content: DymodEntryDocumentV1;
}> | Readonly<{
  type: SubmissionContentData['entries'][string]['type'];
  operation: 'replace';
  target: WorkshopEntryPatchTarget;
  patch: WorkshopEntryPatch;
}>;

export type CompiledDymodContent = Readonly<{
  files: readonly CompiledDymodContentFile[];
  entries: Readonly<Record<string, CompiledDymodPublishedEntry>>;
  readme: string | null;
  styles: Readonly<Record<string, string>>;
}> & (Readonly<{ manifestVersion: 1; manifestPayloadSource: Omit<z.infer<typeof manifestPayloadSchemaV1>, 'files'> }>
  | Readonly<{ manifestVersion: 2; manifestPayloadSource: Omit<z.infer<typeof workshopDymodManifestPayloadSchemaV2>, 'files'> }>
  | Readonly<{ manifestVersion: 3; manifestPayloadSource: Omit<z.infer<typeof workshopDymodManifestPayloadSchemaV3>, 'files'> }>
  | Readonly<{ manifestVersion: 4; manifestPayloadSource: Omit<z.infer<typeof workshopDymodManifestPayloadSchemaV4>, 'files'> }>);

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

function sameExactMembers(actual: readonly string[], expected: readonly string[]): boolean {
  const expectedSet = new Set(expected);
  return actual.length === expected.length
    && new Set(actual).size === actual.length
    && actual.every((value) => expectedSet.has(value));
}

function assertOrdering(content: SubmissionContentData): void {
  // A replacement has no ordering slot: its target keeps its owner's placement.
  const orderedEntryIds = (key: string) => sortedEntries(content.entries)
    .filter(([, entry]) => !isWorkshopReplacementEntry(entry) && workshopEntryOrderingKey(entry.type) === key)
    .map(([entryId]) => entryId);
  if (
    workshopEntryOrderingKeysAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
      .some((key) => !sameExactMembers(content.ordering[key], orderedEntryIds(key)))
    || !sameExactMembers(content.ordering.styleOrder, Object.keys(content.styles))
    || !sameExactMembers(content.ordering.openingPresetOrder, Object.keys(content.openingPresets))
  ) {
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

function assertPublicBlobReleaseLimits(publicBlobs: readonly VerifiedPublicBlob[]): void {
  const distinctBlobBytes = new Map<string, number>();
  for (const blob of publicBlobs) {
    if (!distinctBlobBytes.has(blob.blobId)) {
      distinctBlobBytes.set(blob.blobId, blob.byteLength);
    }
  }
  if (
    publicBlobs.length > WORKSHOP_DYMOD_LIMITS.imageCount
    || publicBlobs.some((blob) => (
      blob.width > WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE
      || blob.height > WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE
      || blob.byteLength > WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES
    ))
    || [...distinctBlobBytes.values()].reduce((sum, byteLength) => sum + byteLength, 0)
      > WORKSHOP_DYMOD_LIMITS.releaseImageBytes
  ) {
    throw new DymodContentCompilerError('CONTENT_LIMIT_EXCEEDED');
  }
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
    // Only raw HTML needs its own inspection: a parse is the largest cost here.
    if (
      rawHtmlErrorCode !== undefined
      && inspectMarkdownResourceReferences(source).rawHtmlRanges.length > 0
    ) {
      throw new DymodContentCompilerError(rawHtmlErrorCode);
    }
    const compiled = transformMarkdownResourceReferences({
      source,
      maxBytes,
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
): string {
  try {
    const inspection = inspectCssResourceReferences(source);
    if (inspection.importRanges.length > 0) {
      throw new DymodContentCompilerError('CSS_IMPORT_FORBIDDEN');
    }
    const compiled = transformCssResourceReferences({
      source,
      maxBytes: dymodPayloadFileByteLimit(sourcePath),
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
  entry: Readonly<{ type: SubmissionContentData['entries'][string]['type']; patch: WorkshopEntryPatch }>,
  assetsById: ReadonlyMap<string, ResolvedAsset>,
  referencedAssetIds: Set<string>,
): WorkshopEntryPatch {
  if (!isWorkshopEntityEntryKind(entry.type)) return entry.patch;
  const publishedPath = (path: string) => path.replace(/^\/images\/(\d+)\/assetId$/u, '/images/$1/url');
  return mapWorkshopEntryPatchImages(entry.patch, (image) => {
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

function compileEntryContent(
  entry: Exclude<SubmissionContentData['entries'][string], Readonly<{ operation: 'replace' }>>,
  assetsById: ReadonlyMap<string, ResolvedAsset>,
  assetsByPath: ReadonlyMap<string, ResolvedAsset>,
  referencedAssetIds: Set<string>,
  maxBytes: number,
): DymodEntryDocumentV1 {
  // The compiler signs native bodies; a resource reference is a caller error.
  requireNativeWorkshopEntry(entry, 'The Dymod content compiler');
  // Only entity bodies own package resources; other bodies are signed verbatim.
  if (!isWorkshopEntityEntry(entry)) return entry.content;

  try {
    const compiledContent = compilePackageMarkdown(
      entry.content.worldbook.content,
      assetsByPath,
      referencedAssetIds,
      maxBytes,
    );
    const projection = projectPublishedWorldbookEntityV1(
      {
        ...entry.content,
        worldbook: {
          ...entry.content.worldbook,
          content: compiledContent,
        },
      },
      (assetId) => {
        const asset = assetsById.get(assetId);
        if (asset === undefined) {
          throw new DymodContentCompilerError('ASSET_CLOSURE_INVALID');
        }
        return asset.url;
      },
    );
    projection.referencedAssetIds.forEach((assetId) => referencedAssetIds.add(assetId));
    return 'injection' in entry.content && entry.content.injection !== undefined
      ? { ...projection.content, injection: entry.content.injection }
      : projection.content;
  } catch (error) {
    if (error instanceof DymodContentCompilerError) throw error;
    throw new DymodContentCompilerError('ASSET_CLOSURE_INVALID', { cause: error });
  }
}

function canonicalJsonBytes(value: unknown): Uint8Array {
  try {
    return UTF8_ENCODER.encode(requireCanonicalJson(value));
  } catch (error) {
    throw new DymodContentCompilerError('CONTENT_SERIALIZATION_FAILED', { cause: error });
  }
}

function normalizedTextBytes(value: string): Uint8Array {
  try {
    return UTF8_ENCODER.encode(normalizedTextSchema.parse(value));
  } catch (error) {
    throw new DymodContentCompilerError('CONTENT_SERIALIZATION_FAILED', { cause: error });
  }
}

/**
 * Purely projects one immutable SubmissionContent snapshot and its already
 * verified public Blob metadata into the deterministic inputs consumed by the
 * signer/archive builder. It performs no database, Blob, Workflow, hashing,
 * signing, or ZIP work.
 */
function compileContent(rawInput: CompileDymodContentInput, manifestVersion: 1 | 2 | 3 | 4): CompiledDymodContent {
  const parsed = compileDymodContentInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new DymodContentCompilerError('INPUT_INVALID', { cause: parsed.error });
  }
  const { submissionContent: content, verifiedPublicBlobs } = parsed.data;
  assertPublicBlobReleaseLimits(verifiedPublicBlobs);
  assertOrdering(content);
  if (manifestVersion === 1 && (Object.keys(content.openingPresets).length !== 0
    || content.ordering.openingPresetOrder.length !== 0)) {
    throw new DymodContentCompilerError('INPUT_INVALID');
  }
  // Historical manifests hold only entry-content 1; only frozen v1/v2 replays use them.
  if (manifestVersion < 3 && lowestWorkshopEntryContentVersion(Object.values(content.entries)) !== 1) {
    throw new DymodContentCompilerError('INPUT_INVALID');
  }

  const { assetsById, assetsByPath } = buildAssetClosure(content, verifiedPublicBlobs);
  const referencedAssetIds = new Set(
    workshopDymodPackageReleaseRootAssetIds(content.assets),
  );
  const files: CompiledDymodContentFile[] = [];
  const checkFile = createDymodPayloadSizeCheck();
  const appendFile = (path: string, bytes: Uint8Array) => {
    checkFile(path, bytes.byteLength);
    files.push(Object.freeze({ path, bytes }));
  };
  const entries: Record<string, CompiledDymodPublishedEntry> = {};
  const styles: Record<string, string> = {};
  const entryIndexes: Record<string, unknown> = {};
  // Manifest v3 and v4 sign the canonical entry-content tag; an index entry
  // states its operation exactly when that version has operations.
  const contentVersion = lowestWorkshopEntryContentVersion(Object.values(content.entries));
  const operations = workshopEntryContentVersionHasOperations(contentVersion);

  for (const [entryId, entry] of sortedEntries(content.entries)) {
    const path = workshopEntryArchivePath(entry.type, entryId);
    if (isWorkshopReplacementEntry(entry)) {
      // A replacement signs its target and ordered patch as its entry document.
      const patch = compileEntryPatch(entry, assetsById, referencedAssetIds);
      appendFile(path, canonicalJsonBytes({ target: entry.target, patch }));
      entries[entryId] = Object.freeze({ type: entry.type, operation: 'replace', target: entry.target, patch });
      entryIndexes[entryId] = { type: entry.type, operation: 'replace', path };
      continue;
    }
    const publishedContent = compileEntryContent(
      entry,
      assetsById,
      assetsByPath,
      referencedAssetIds,
      dymodPayloadFileByteLimit(path),
    );
    appendFile(path, canonicalJsonBytes(publishedContent));
    const defaultEnabled = workshopEntryDefaultEnabled(entry);
    entries[entryId] = Object.freeze({
      type: entry.type,
      operation: 'add',
      defaultEnabled,
      content: publishedContent,
    });
    entryIndexes[entryId] = {
      type: entry.type,
      ...(operations ? { operation: 'add' } : {}),
      path,
      defaultEnabled,
    };
  }

  let readme: string | null = null;
  if (content.readme !== null) {
    readme = compilePackageMarkdown(
      content.readme,
      assetsByPath,
      referencedAssetIds,
      dymodPayloadFileByteLimit(README_PATH),
      'README_RAW_HTML_FORBIDDEN',
    );
    appendFile(README_PATH, normalizedTextBytes(readme));
  }

  for (const [path, source] of sortedEntries(content.styles)) {
    const publishedSource = compileCss(path, source, assetsByPath, referencedAssetIds);
    appendFile(path, normalizedTextBytes(publishedSource));
    styles[path] = publishedSource;
  }

  if (
    referencedAssetIds.size !== Object.keys(content.assets).length
    || [...referencedAssetIds].some((assetId) => !(assetId in content.assets))
  ) {
    throw new DymodContentCompilerError('ASSET_CLOSURE_INVALID');
  }

  files.sort((left, right) => compareBinaryText(left.path, right.path));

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
  const projection = manifestVersion === 1
    ? { manifestVersion: 1 as const, manifestPayloadSource: dymodManifestPayloadSourceSchemaV1.parse(payloadSource) }
    : manifestVersion === 2
      ? { manifestVersion: 2 as const, manifestPayloadSource: dymodManifestPayloadSourceSchemaV2.parse(payloadSource) }
      : manifestVersion === 3
        ? { manifestVersion: 3 as const, manifestPayloadSource: dymodManifestPayloadSourceSchemaV3.parse(payloadSource) }
        : { manifestVersion: 4 as const, manifestPayloadSource: dymodManifestPayloadSourceSchemaV4.parse(payloadSource) };

  Object.freeze(projection.manifestPayloadSource);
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
 * Profile v3 compiles the current Manifest v3 and emits the lowest registered
 * version that represents it exactly: Manifest v2 for entry-content 1. Sealed
 * replay passes the recorded version, which must still represent it exactly.
 */
function compileProfileV3(rawInput: CompileDymodContentInput, manifestVersion?: 2 | 3): CompiledDymodContent {
  const compiled = compileContent(rawInput, 3);
  if (manifestVersion === 3) return compiled;
  const source = compiled.manifestPayloadSource;
  const reference = readBackDymodManifestPayloadSource(source);
  if (!reference.success) throw new DymodContentCompilerError('INPUT_INVALID');
  const lowered = manifestVersion === 2
    ? lowerDownlevelExactly(dymodManifestPayloadSourceDownlevelV2, source, readBackDymodManifestPayloadSource, reference.data)
    : lowestRepresentableDownlevel([dymodManifestPayloadSourceDownlevelV2], source, readBackDymodManifestPayloadSource, reference.data);
  if (!lowered.success) {
    if (manifestVersion === 2) throw new DymodContentCompilerError('INPUT_INVALID');
    return compiled;
  }
  return Object.freeze({ ...compiled, manifestVersion: 2, manifestPayloadSource: Object.freeze(lowered.data) });
}

/**
 * Profile v4 compiles the current Manifest v4, whose images are package-keyed,
 * and emits the lowest registered version that represents it exactly: v2 or v3
 * when the release publishes no image. Sealed replay passes the recorded
 * version, which must still represent it exactly.
 */
function compileProfileV4(rawInput: CompileDymodContentInput, manifestVersion?: 2 | 3 | 4): CompiledDymodContent {
  const compiled = compileContent(rawInput, 4);
  if (manifestVersion === 4) return compiled;
  const source = compiled.manifestPayloadSource;
  const reference = readBackDymodManifestPayloadSource(source);
  if (!reference.success) throw new DymodContentCompilerError('INPUT_INVALID');
  const downlevel = dymodManifestPayloadSourceDownlevelFromV4.filter(({ schemaVersion }) => (
    manifestVersion === undefined || schemaVersion === manifestVersion
  ));
  for (const version of downlevel) {
    const lowered = lowerDownlevelExactly(version, source, readBackDymodManifestPayloadSource, reference.data);
    if (!lowered.success) continue;
    return Object.freeze({
      ...compiled,
      manifestVersion: version.schemaVersion,
      manifestPayloadSource: Object.freeze(lowered.data),
    }) as CompiledDymodContent;
  }
  if (manifestVersion !== undefined) throw new DymodContentCompilerError('INPUT_INVALID');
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
    return compileProfileV4(rawInput, manifestVersion);
  }
  // Only profile v4 names images by package-shared pathnames, in Manifest v4.
  if (manifestVersion === 4) throw new DymodContentCompilerError('CONTENT_COMPILER_PROFILE_UNSUPPORTED');
  if (profile.schemaVersion === 3) {
    if (manifestVersion === 1) throw new DymodContentCompilerError('CONTENT_COMPILER_PROFILE_UNSUPPORTED');
    return compileProfileV3(rawInput, manifestVersion);
  }
  // Profile v1 produced Manifest v1 and v2; profile v2 produced Manifest v2.
  const version = manifestVersion ?? profile.schemaVersion;
  if (version === 3 || (profile.schemaVersion === 2 && version !== 2)) {
    throw new DymodContentCompilerError('CONTENT_COMPILER_PROFILE_UNSUPPORTED');
  }
  return compileContent(rawInput, version);
}

export type DymodWriterLimitCheck = 'within' | 'exceeded' | 'undetermined';

function longestPublicBlobUrl(sha256: string): string {
  const prefix = `https://release-store.invalid/${sha256}/`;
  return prefix + 'x'.repeat(WORKSHOP_PUBLIC_BLOB_URL_MAX_BYTES - prefix.length);
}

/**
 * Checks unpublished content against the archive writer limits by compiling
 * it exactly as publication will, with every image bound to the longest URL a
 * release store accepts: the measured files are an upper bound of the files
 * publication writes, so content within them cannot fail publication on
 * size. Content that stops compilation for another reason, including the
 * release image limits, is `undetermined`: the validation rule that owns that
 * reason reports it.
 */
export function checkDymodContentWriterLimits(submissionContent: SubmissionContentData): DymodWriterLimitCheck {
  const verifiedPublicBlobs = Object.values(submissionContent.assets).map(({ source }) => ({
    blobId: source.blobId,
    url: longestPublicBlobUrl(source.sha256),
    sha256: source.sha256,
    mimeType: source.mimeType,
    width: source.width,
    height: source.height,
    byteLength: source.byteLength,
  }));
  try {
    assertPublicBlobReleaseLimits(verifiedPublicBlobs);
  } catch {
    return 'undetermined';
  }
  try {
    compileDymodContent({ submissionContent, verifiedPublicBlobs });
    return 'within';
  } catch (error) {
    return error instanceof DymodContentCompilerError && error.code === 'CONTENT_LIMIT_EXCEEDED'
      ? 'exceeded'
      : 'undetermined';
  }
}
