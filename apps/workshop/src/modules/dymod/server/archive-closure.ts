import 'server-only';

import { createHash } from 'node:crypto';

import { isSafeWorkshopMarkdownExternalLink } from '@daoyuan/catalog/embed/protocol/workshop-dymod/markdown-link-policy';
import {
  buildWorkshopDymodReleaseAssetPathnameV1,
  parseWorkshopDymodReleaseAssetPathnameV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/release-asset-pathname';
import { workshopDymodPackageReleaseRootAssetIds } from '@daoyuan/catalog/embed/protocol/workshop-dymod/release-root-policy';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  WORKSHOP_RELEASE_MAX_IMAGE_BYTES,
  WORKSHOP_RELEASE_MAX_IMAGE_COUNT,
} from '@/modules/assets/domain';
import {
  normalizedTextSchema,
  packageIdentitySchemaV1,
  validateManifestSemanticsV1,
  type ManifestPayloadV2,
  type DymodManifestWire,
  manifestPayloadSchemaV2,
} from '@/modules/content/domain';
import {
  inspectCssResourceReferences,
  inspectMarkdownResourceReferences,
} from '@/modules/content/server';
import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  dymodEntryDocumentSchemasV1,
  dymodManifestCodec,
  getDymodEntryByteLimit,
  DymodManifestSchemaVersion,
  type DymodEntryDocumentV1,
  type DymodEntryDocumentsV1,
} from '@/modules/dymod/domain';
import {
  resolvePrePublicationCandidate,
  trustedCatalogSnapshotDataSchemaV1,
} from '@/modules/resolution/domain';

import { DymodArchiveError } from './archive-errors';
import { compareDymodUtf8Paths } from './archive-profile';

const allowedPayloadPath = /^(?:(?:worldbooks|characters|regex)\/entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json|README\.md|assets\/[a-z][a-z0-9_-]*\.css)$/;
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

export type DymodArchiveContentFile = Readonly<{
  path: string;
  bytes: Uint8Array;
}>;

export const DymodArchiveVerificationContextSchemaVersion = 1 as const;

const exactPublicBlobOriginSchema = z.url().startsWith('https://').refine((value) => {
  try {
    const url = new URL(value);
    return url.origin === value
      && url.username === ''
      && url.password === ''
      && url.pathname === '/'
      && url.search === ''
      && url.hash === '';
  } catch {
    return false;
  }
}, 'Expected an exact HTTPS origin without a path');

export const dymodArchiveVerificationContextSchemaV1 = z.strictObject({
  schemaVersion: z.literal(DymodArchiveVerificationContextSchemaVersion),
  expectedPackage: packageIdentitySchemaV1,
  packageRecordId: z.uuidv7().refine((value) => value === value.toLowerCase()),
  publicBlobOrigin: exactPublicBlobOriginSchema,
  trustedCatalog: trustedCatalogSnapshotDataSchemaV1,
});

export type DymodArchiveVerificationContextV1 = z.infer<
  typeof dymodArchiveVerificationContextSchemaV1
>;

export function decodeDymodArchiveVerificationContext(
  value: unknown,
): DymodArchiveVerificationContextV1 {
  return dymodArchiveVerificationContextSchemaV1.parse(value);
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function decodeUtf8(path: string, bytes: Uint8Array): string {
  if (
    bytes.byteLength >= 3
    && bytes[0] === 0xef
    && bytes[1] === 0xbb
    && bytes[2] === 0xbf
  ) {
    throw new DymodArchiveError(
      'FILE_CONTENT_INVALID',
      `${path} must not include a UTF-8 byte-order mark`,
    );
  }
  try {
    return utf8Decoder.decode(bytes);
  } catch (error) {
    throw new DymodArchiveError(
      'FILE_CONTENT_INVALID',
      `${path} must contain valid UTF-8`,
      { cause: error },
    );
  }
}

function decodeCanonicalEntryJson(
  path: string,
  bytes: Uint8Array,
  schema: z.ZodType<DymodEntryDocumentV1>,
): DymodEntryDocumentV1 {
  const json = decodeUtf8(path, bytes);
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (error) {
    throw new DymodArchiveError(
      'FILE_CONTENT_INVALID',
      `${path} must contain valid JSON`,
      { cause: error },
    );
  }
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new DymodArchiveError(
      'FILE_CONTENT_INVALID',
      `${path} does not match its strict entry schema`,
      { cause: result.error },
    );
  }
  if (requireCanonicalJson(result.data) !== json) {
    throw new DymodArchiveError(
      'FILE_CONTENT_INVALID',
      `${path} must use RFC 8785 canonical JSON bytes`,
    );
  }
  return result.data;
}

function assertTextContent(path: string, bytes: Uint8Array): string {
  const text = decodeUtf8(path, bytes);
  const result = normalizedTextSchema.safeParse(text);
  if (!result.success) {
    throw new DymodArchiveError(
      'FILE_CONTENT_INVALID',
      `${path} must use well-formed NFC Unicode and LF line endings`,
      { cause: result.error },
    );
  }
  return result.data;
}

function assertResourceClosure(
  manifest: DymodManifestWire,
  entryDocuments: DymodEntryDocumentsV1,
  textFiles: ReadonlyMap<string, string>,
  context: DymodArchiveVerificationContextV1,
): void {
  const publicBlobOrigin = context.publicBlobOrigin;
  if (
    Object.keys(manifest.payload.assets).length > WORKSHOP_RELEASE_MAX_IMAGE_COUNT
    || manifest.payload.blobs.length > WORKSHOP_RELEASE_MAX_IMAGE_COUNT
    || manifest.payload.blobs.some((blob) => (
      blob.width > WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE
      || blob.height > WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE
      || blob.byteLength > WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES
    ))
    || manifest.payload.blobs.reduce((sum, blob) => sum + blob.byteLength, 0)
      > WORKSHOP_RELEASE_MAX_IMAGE_BYTES
  ) {
    throw new DymodArchiveError(
      'RESOURCE_CLOSURE_INVALID',
      'Manifest image metadata exceeds the Workshop release policy',
    );
  }
  if (
    requireCanonicalJson(context.expectedPackage)
    !== requireCanonicalJson(manifest.payload.package)
  ) {
    throw new DymodArchiveError(
      'RESOURCE_CLOSURE_INVALID',
      'Manifest package identity does not match the expected release lineage',
    );
  }
  const blobById = new Map(manifest.payload.blobs.map((blob) => [blob.blobId, blob]));
  const assetIdByUrl = new Map<string, string>();
  for (const [assetId, asset] of Object.entries(manifest.payload.assets)) {
    const blob = blobById.get(asset.blobId);
    if (blob === undefined) {
      throw new DymodArchiveError(
        'RESOURCE_CLOSURE_INVALID',
        `Asset ${assetId} references an unknown Blob`,
      );
    }
    let url: URL;
    try {
      url = new URL(blob.url);
    } catch (error) {
      throw new DymodArchiveError('RESOURCE_CLOSURE_INVALID', 'Blob URL is invalid', {
        cause: error,
      });
    }
    let pathnameIdentity;
    try {
      pathnameIdentity = parseWorkshopDymodReleaseAssetPathnameV1(
        url.pathname.startsWith('/') ? url.pathname.slice(1) : url.pathname,
      );
    } catch {
      throw new DymodArchiveError(
        'RESOURCE_CLOSURE_INVALID',
        'Blob URL does not use a canonical Workshop release asset pathname',
      );
    }
    const expectedPathname = buildWorkshopDymodReleaseAssetPathnameV1({
      packageRecordId: context.packageRecordId,
      version: manifest.payload.package.version,
      sha256: blob.sha256,
    });
    if (
      url.origin !== publicBlobOrigin
      || url.pathname !== `/${expectedPathname}`
      || pathnameIdentity.packageRecordId !== context.packageRecordId
      || pathnameIdentity.version !== manifest.payload.package.version
      || pathnameIdentity.sha256 !== blob.sha256
      || url.search !== ''
      || url.hash !== ''
      || url.username !== ''
      || url.password !== ''
      || assetIdByUrl.has(url.href)
    ) {
      throw new DymodArchiveError(
        'RESOURCE_CLOSURE_INVALID',
        'Blob URL does not belong to the expected immutable Workshop release path',
      );
    }
    assetIdByUrl.set(url.href, assetId);
  }

  const referencedAssetIds = new Set(
    workshopDymodPackageReleaseRootAssetIds(manifest.payload.assets),
  );
  const addMarkdownReferences = (
    source: string,
    { allowRawHtml }: Readonly<{ allowRawHtml: boolean }>,
  ) => {
    const inspection = inspectMarkdownResourceReferences(source);
    if (!allowRawHtml && inspection.rawHtmlRanges.length > 0) {
      throw new TypeError('Compiled Markdown raw HTML is forbidden');
    }
    for (const reference of inspection.references) {
      const assetId = assetIdByUrl.get(reference.destination);
      if (assetId !== undefined) {
        referencedAssetIds.add(assetId);
      } else if (
        reference.kind === 'image'
        || !isSafeWorkshopMarkdownExternalLink(reference.destination)
      ) {
        throw new TypeError(
          'Compiled Markdown contains an unresolved or external image resource',
        );
      }
    }
  };

  try {
    for (const [entryId, index] of Object.entries(manifest.payload.entries)) {
      if (index.type === 'regex') continue;
      const document = entryDocuments[entryId];
      if (document === undefined || !('images' in document)) {
        throw new DymodArchiveError(
          'RESOURCE_CLOSURE_INVALID',
          `Worldbook entity ${entryId} is missing its validated document`,
        );
      }
      for (const image of document.images) {
        const assetId = assetIdByUrl.get(image.url);
        if (assetId === undefined) {
          throw new DymodArchiveError(
            'RESOURCE_CLOSURE_INVALID',
            `Worldbook entity ${entryId} references an undeclared image URL`,
          );
        }
        referencedAssetIds.add(assetId);
      }
      addMarkdownReferences(document.worldbook.content, { allowRawHtml: true });
    }
    const readme = textFiles.get('README.md');
    if (readme !== undefined) {
      addMarkdownReferences(readme, { allowRawHtml: false });
    }

    for (const [path, css] of textFiles) {
      if (!path.endsWith('.css')) continue;
      const inspection = inspectCssResourceReferences(css);
      if (inspection.importRanges.length > 0) {
        throw new TypeError('CSS imports are forbidden');
      }
      for (const { destination } of inspection.references) {
        const assetId = destination === null ? undefined : assetIdByUrl.get(destination);
        if (assetId === undefined) {
          throw new TypeError('CSS contains an unresolved or external resource');
        }
        referencedAssetIds.add(assetId);
      }
    }
  } catch (error) {
    if (error instanceof DymodArchiveError) throw error;
    throw new DymodArchiveError(
      'RESOURCE_CLOSURE_INVALID',
      'Compiled Markdown or CSS resource references are not closed',
      { cause: error },
    );
  }

  const assetIds = Object.keys(manifest.payload.assets);
  if (
    referencedAssetIds.size !== assetIds.length
    || assetIds.some((assetId) => !referencedAssetIds.has(assetId))
  ) {
    throw new DymodArchiveError(
      'RESOURCE_CLOSURE_INVALID',
      'Every declared asset must be a package release root or used by entry, README, or CSS content',
    );
  }
}

function assertDependencyClosure(
  manifest: DymodManifestWire,
  context: DymodArchiveVerificationContextV1,
): void {
  const knownTargets = new Set<string>([
    ...context.trustedCatalog.cardManifests.flatMap(({ components }) => (
      components.map(({ id }) => id)
    )),
    ...context.trustedCatalog.packages.map(({ id }) => id),
  ]);
  for (const [relation, targets] of [
    ['dependency', manifest.payload.dependencies],
    ['conflict', manifest.payload.conflicts],
  ] as const) {
    const unknownTarget = Object.keys(targets)
      .filter((targetId) => !knownTargets.has(targetId))
      .sort(compareDymodUtf8Paths)[0];
    if (unknownTarget !== undefined) {
      throw new DymodArchiveError(
        'DEPENDENCY_CLOSURE_INVALID',
        `Manifest ${relation} target is absent from the trusted catalog: ${unknownTarget}`,
      );
    }
  }
  const entries = Object.entries(manifest.payload.entries)
    .sort(([left], [right]) => compareDymodUtf8Paths(left, right))
    .map(([entryId, entry]) => ({
      entryId,
      kind: entry.type,
      defaultEnabled: entry.defaultEnabled,
    }));
  if (entries.length === 0) return;
  let resolution;
  try {
    resolution = resolvePrePublicationCandidate({
      id: manifest.payload.package.id,
      type: manifest.payload.package.type,
      version: manifest.payload.package.version,
      dependencies: manifest.payload.dependencies,
      conflicts: manifest.payload.conflicts,
      entries,
    }, context.trustedCatalog);
  } catch (error) {
    throw new DymodArchiveError(
      'DEPENDENCY_CLOSURE_INVALID',
      'Manifest dependency candidate or trusted catalog is invalid',
      { cause: error },
    );
  }
  if (!resolution.resolvable) {
    throw new DymodArchiveError(
      'DEPENDENCY_CLOSURE_INVALID',
      'Manifest dependencies do not resolve against any trusted core version',
      { cause: resolution.attempts },
    );
  }
}

function parseVerificationContext(
  value: DymodArchiveVerificationContextV1,
): DymodArchiveVerificationContextV1 {
  let result: DymodArchiveVerificationContextV1;
  try {
    result = decodeDymodArchiveVerificationContext(value);
  } catch (error) {
    throw new DymodArchiveError(
      'RESOURCE_CLOSURE_INVALID',
      'Archive verification context is invalid',
      { cause: error },
    );
  }
  const freeze = (value: unknown, visited = new WeakSet<object>()): void => {
    if (typeof value !== 'object' || value === null || visited.has(value)) return;
    visited.add(value);
    Object.values(value).forEach((child) => freeze(child, visited));
    Object.freeze(value);
  };
  freeze(result);
  return result;
}

export function assertDymodArchiveClosure(
  manifestInput: DymodManifestWire,
  filesInput: readonly DymodArchiveContentFile[],
  verificationContextInput: DymodArchiveVerificationContextV1,
): DymodManifestWire {
  const verificationContext = parseVerificationContext(verificationContextInput);
  let manifest: DymodManifestWire;
  try {
    manifest = dymodManifestCodec.decodeWire(manifestInput);
  } catch (error) {
    throw new DymodArchiveError('MANIFEST_INVALID', 'Manifest does not match a supported schema', {
      cause: error,
    });
  }

  const { limits } = DYMOD_ARCHIVE_BUILD_PROFILE_V1;
  const declaredFiles = manifest.payload.files;
  if (declaredFiles.length + 1 > limits.maxArchiveEntries) {
    throw new DymodArchiveError(
      'ARCHIVE_ENTRY_LIMIT_EXCEEDED',
      `Archive exceeds ${limits.maxArchiveEntries} entries`,
    );
  }
  const declaredPaths = declaredFiles.map(({ path }) => path);
  if (
    new Set(declaredPaths).size !== declaredPaths.length
    || declaredPaths.some((path) => !allowedPayloadPath.test(path))
    || declaredPaths.some((path, index) => (
      index > 0 && compareDymodUtf8Paths(declaredPaths[index - 1], path) >= 0
    ))
  ) {
    throw new DymodArchiveError(
      'FILE_INVENTORY_INVALID',
      'Manifest files must be unique, supported, and UTF-8 lexicographically sorted',
    );
  }
  if (manifest.payload.blobs.some((blob, index, blobs) => (
    index > 0 && compareDymodUtf8Paths(blobs[index - 1].blobId, blob.blobId) >= 0
  ))) {
    throw new DymodArchiveError(
      'SEMANTIC_CLOSURE_INVALID',
      'Manifest blobs must use strict UTF-8 lexicographic blobId order',
    );
  }

  const files = new Map<string, Uint8Array>();
  for (const file of filesInput) {
    if (files.has(file.path)) {
      throw new DymodArchiveError(
        'FILE_INVENTORY_INVALID',
        `Duplicate content file: ${file.path}`,
      );
    }
    files.set(file.path, file.bytes);
  }
  if (
    files.size !== declaredPaths.length
    || declaredPaths.some((path) => !files.has(path))
    || [...files.keys()].some((path) => !declaredPaths.includes(path))
  ) {
    throw new DymodArchiveError(
      'FILE_INVENTORY_INVALID',
      'Archive content must exactly match manifest.payload.files',
    );
  }

  let payloadBytes = 0;
  const entryDocuments: Record<string, DymodEntryDocumentV1> = {};
  const indexedEntriesByPath = new Map(Object.entries(manifest.payload.entries).map(
    ([entryId, index]) => [index.path, { entryId, index }] as const,
  ));
  const textFiles = new Map<string, string>();
  for (const declared of declaredFiles) {
    const bytes = files.get(declared.path);
    if (bytes === undefined) {
      throw new DymodArchiveError('FILE_INVENTORY_INVALID', `Missing file: ${declared.path}`);
    }
    const byteLimit = getDymodEntryByteLimit(declared.path);
    if (byteLimit === undefined || bytes.byteLength > byteLimit) {
      throw new DymodArchiveError(
        'ARCHIVE_ENTRY_LIMIT_EXCEEDED',
        `${declared.path} exceeds its byte limit`,
      );
    }
    payloadBytes += bytes.byteLength;
    if (payloadBytes > limits.maxPayloadFileBytes) {
      throw new DymodArchiveError(
        'ARCHIVE_ENTRY_LIMIT_EXCEEDED',
        'Payload files exceed the aggregate byte limit',
      );
    }
    if (bytes.byteLength !== declared.byteLength || sha256(bytes) !== declared.sha256) {
      throw new DymodArchiveError(
        'FILE_INTEGRITY_INVALID',
        `${declared.path} does not match its declared length and SHA-256`,
      );
    }

    const indexedEntry = indexedEntriesByPath.get(declared.path);
    if (indexedEntry !== undefined) {
      entryDocuments[indexedEntry.entryId] = decodeCanonicalEntryJson(
        declared.path,
        bytes,
        dymodEntryDocumentSchemasV1[indexedEntry.index.type],
      );
    } else {
      textFiles.set(declared.path, assertTextContent(declared.path, bytes));
    }
  }

  const semanticResult = validateManifestSemanticsV1(manifest, entryDocuments);
  if (!semanticResult.success) {
    throw new DymodArchiveError(
      'SEMANTIC_CLOSURE_INVALID',
      'Manifest and entry documents do not form a valid Dymod closure',
      { cause: semanticResult.findings },
    );
  }
  assertResourceClosure(
    semanticResult.manifest,
    entryDocuments,
    textFiles,
    verificationContext,
  );
  assertDependencyClosure(semanticResult.manifest, verificationContext);
  return semanticResult.manifest;
}

/** Executes the complete V1 closure before any platform signing key is used. */
export function assertUnsignedDymodPayloadClosureV1(
  payload: ManifestPayloadV2,
  files: readonly DymodArchiveContentFile[],
  verificationContext: DymodArchiveVerificationContextV1,
): ManifestPayloadV2 {
  const manifest = dymodManifestCodec.encode({
    schemaVersion: DymodManifestSchemaVersion,
    payload,
    signature: {
      algorithm: 'Ed25519',
      keyId: 'closure-preflight-v1',
      value: 'A'.repeat(86),
    },
  });
  const verified = assertDymodArchiveClosure(manifest, files, verificationContext);
  return manifestPayloadSchemaV2.parse(verified.payload);
}
