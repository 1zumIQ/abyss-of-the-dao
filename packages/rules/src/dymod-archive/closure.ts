import 'server-only';

import { createHash } from 'node:crypto';

import { isSafeWorkshopMarkdownExternalLink } from '@daoyuan/domain/dymod/markdown-link-policy';
import {
  isWorkshopEntityEntry,
  isWorkshopReplacementEntry,
} from '@daoyuan/domain/entry-content/facts';
import { mapWorkshopEntryPatchImages } from '@daoyuan/domain/entry-content';
import {
  buildWorkshopDymodReleaseAssetPathnameV1,
  buildWorkshopDymodReleaseAssetPathnameV2,
} from '@daoyuan/content/workshop-identity/release-object-pathname';
import { workshopDymodPackageReleaseRootAssetIds } from '@daoyuan/domain/dymod/release-root-policy';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import { z } from 'zod';

import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/domain/dymod/contracts';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
} from '@daoyuan/domain/normalized-image';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import {
  packageIdentitySchemaV1,
  type DymodManifestWire,
} from '@daoyuan/domain/mod-content/manifest';
import {
  validateDecodedManifestSemantics,
  type DecodedDymodEntryDocuments,
} from '@daoyuan/rules/manifest-semantics';
import {
  inspectCssResourceReferences,
  inspectMarkdownResourceReferences,
} from '@daoyuan/domain/resource-references';
import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V2,
  getDymodEntryByteLimit,
} from '@daoyuan/domain/dymod/build-profile';
import {
  dymodEntryDocumentSchema,
  dymodReplacementDocumentSchema,
  type DymodEntryDocumentV1,
  type DymodReplacementDocument,
} from '@daoyuan/domain/dymod/manifest-wire';
import {
  dymodManifestCodec,
} from '@daoyuan/domain/dymod/manifest-codec';
import {
  isActiveRelationTargetId,
  isHistoricalCardComponentId,
  resolvePrePublicationCandidate,
} from '@daoyuan/domain/resolution';
import { trustedCatalogSnapshotDataSchemaV2 } from '@daoyuan/domain/resolution/contracts';

import {
  compareDymodUtf8Paths,
  DymodArchiveError,
  isDymodArchivePayloadPath,
} from '@daoyuan/domain/dymod/archive-profile';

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

const dymodArchiveVerificationContextSchemaV1 = z.strictObject({
  schemaVersion: z.literal(DymodArchiveVerificationContextSchemaVersion),
  expectedPackage: packageIdentitySchemaV1,
  packageRecordId: z.uuidv7().refine((value) => value === value.toLowerCase()),
  publicBlobOrigin: exactPublicBlobOriginSchema,
  trustedCatalog: trustedCatalogSnapshotDataSchemaV2,
});

export type DymodArchiveVerificationContextV1 = z.infer<
  typeof dymodArchiveVerificationContextSchemaV1
>;

const validatedContexts = new WeakSet<object>();

export function decodeDymodArchiveVerificationContext(
  value: unknown,
  options?: Readonly<{ freeze: true }>,
): DymodArchiveVerificationContextV1 {
  if (!options?.freeze) return dymodArchiveVerificationContextSchemaV1.parse(value);
  if (typeof value === 'object' && value !== null && validatedContexts.has(value)) {
    return value as DymodArchiveVerificationContextV1;
  }
  const context = deepFreeze(dymodArchiveVerificationContextSchemaV1.parse(value));
  validatedContexts.add(context);
  return context;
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

function decodeCanonicalEntryJson<Document extends DymodEntryDocumentV1 | DymodReplacementDocument>(
  path: string,
  bytes: Uint8Array,
  schema: z.ZodType<Document>,
): Document {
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
  entryDocuments: DecodedDymodEntryDocuments,
  textFiles: ReadonlyMap<string, string>,
  context: DymodArchiveVerificationContextV1,
): void {
  const publicBlobOrigin = context.publicBlobOrigin;
  if (
    Object.keys(manifest.payload.assets).length > WORKSHOP_DYMOD_LIMITS.imageCount
    || manifest.payload.blobs.length > WORKSHOP_DYMOD_LIMITS.imageCount
    || manifest.payload.blobs.some((blob) => (
      blob.width > WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE
      || blob.height > WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE
      || blob.byteLength > WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES
    ))
    || manifest.payload.blobs.reduce((sum, blob) => sum + blob.byteLength, 0)
      > WORKSHOP_DYMOD_LIMITS.releaseImageBytes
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
    // The signed version fixes where the image is: Manifest v4 names the
    // package-shared pathname, earlier versions the pathname of their release.
    let expectedPathname: string;
    try {
      expectedPathname = manifest.schemaVersion >= 4
        ? buildWorkshopDymodReleaseAssetPathnameV2({
            packageRecordId: context.packageRecordId,
            sha256: blob.sha256,
          })
        : buildWorkshopDymodReleaseAssetPathnameV1({
            packageRecordId: context.packageRecordId,
            version: manifest.payload.package.version,
            sha256: blob.sha256,
          });
    } catch (error) {
      throw new DymodArchiveError(
        'RESOURCE_CLOSURE_INVALID',
        'Blob URL does not use a canonical Workshop release asset pathname',
        { cause: error },
      );
    }
    if (
      url.origin !== publicBlobOrigin
      || url.pathname !== `/${expectedPathname}`
      || url.search !== ''
      || url.hash !== ''
      || url.username !== ''
      || url.password !== ''
      || assetIdByUrl.has(url.href)
    ) {
      throw new DymodArchiveError(
        'RESOURCE_CLOSURE_INVALID',
        'Blob URL does not belong to the expected immutable Workshop image path',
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
      // Regex and script bodies are signed verbatim and reference no package resources.
      if (!isWorkshopEntityEntry(index)) continue;
      if (isWorkshopReplacementEntry(index)) {
        // A patch value names this package's images by their published URL;
        // an image the target already published keeps its owner's URL, and
        // patched text is not Markdown this package compiled.
        const document = entryDocuments[entryId];
        if (document === undefined || !('patch' in document)) {
          throw new DymodArchiveError(
            'RESOURCE_CLOSURE_INVALID',
            `Replacement ${entryId} is missing its validated document`,
          );
        }
        mapWorkshopEntryPatchImages(document.patch, (image) => {
          const assetId = typeof image.url === 'string' ? assetIdByUrl.get(image.url) : undefined;
          if (assetId !== undefined) referencedAssetIds.add(assetId);
          return image;
        });
        continue;
      }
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

/**
 * Relation targets resolve against the trusted catalog: the core of each
 * trusted card and the catalog's packages. A shipped release may name a card
 * component of the card before it became one core; that identity is judged
 * by its grammar, whether or not the frozen catalog still lists it, and
 * resolution reads it through `normalizeReleaseRelations`. Such a release was
 * proven resolvable when it shipped against the components it names, which a
 * single-core catalog no longer has, so its signed relations are not solved
 * again here: installation decides its eligibility. New submissions name
 * only the core and packages, which the submission rules require.
 */
function assertDependencyClosure(
  manifest: DymodManifestWire,
  entryDocuments: DecodedDymodEntryDocuments,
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
      .filter((targetId) => !knownTargets.has(targetId) && !isHistoricalCardComponentId(targetId))
      .sort(compareDymodUtf8Paths)[0];
    if (unknownTarget !== undefined) {
      throw new DymodArchiveError(
        'DEPENDENCY_CLOSURE_INVALID',
        `Manifest ${relation} target is absent from the trusted catalog: ${unknownTarget}`,
      );
    }
  }
  // Both operations count for runtime eligibility: a patch-only release resolves too.
  const entries = Object.entries(manifest.payload.entries)
    .sort(([left], [right]) => compareDymodUtf8Paths(left, right))
    .map(([entryId, entry]) => {
      if (!isWorkshopReplacementEntry(entry)) {
        return { entryId, kind: entry.type, operation: 'add' as const, defaultEnabled: entry.defaultEnabled };
      }
      const document = entryDocuments[entryId];
      if (document === undefined || !('patch' in document)) {
        throw new DymodArchiveError(
          'DEPENDENCY_CLOSURE_INVALID',
          `Replacement ${entryId} is missing its validated document`,
        );
      }
      return { entryId, kind: entry.type, operation: 'replace' as const, target: document.target };
    });
  if (entries.length === 0) return;
  if (
    ![...Object.keys(manifest.payload.dependencies), ...Object.keys(manifest.payload.conflicts)]
      .every(isActiveRelationTargetId)
  ) return;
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

export function parseVerificationContext(
  value: DymodArchiveVerificationContextV1,
): DymodArchiveVerificationContextV1 {
  try {
    return decodeDymodArchiveVerificationContext(value, { freeze: true });
  } catch (error) {
    throw new DymodArchiveError(
      'RESOURCE_CLOSURE_INVALID',
      'Archive verification context is invalid',
      { cause: error },
    );
  }
}

export function assertDymodArchiveClosure(
  manifestInput: DymodManifestWire,
  filesInput: readonly DymodArchiveContentFile[],
  verificationContextInput: DymodArchiveVerificationContextV1,
): DymodArchiveVerificationContextV1 {
  const verificationContext = parseVerificationContext(verificationContextInput);
  let manifest: DymodManifestWire;
  try {
    manifest = dymodManifestCodec.decodeWire(manifestInput);
  } catch (error) {
    throw new DymodArchiveError('MANIFEST_INVALID', 'Manifest does not match a supported schema', {
      cause: error,
    });
  }

  const { limits } = DYMOD_ARCHIVE_BUILD_PROFILE_V2;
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
    || declaredPaths.some((path) => !isDymodArchivePayloadPath(path))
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
  ) {
    throw new DymodArchiveError(
      'FILE_INVENTORY_INVALID',
      'Archive content must exactly match manifest.payload.files',
    );
  }

  let payloadBytes = 0;
  const entryDocuments: Record<string, DymodEntryDocumentV1 | DymodReplacementDocument> = {};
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
      // A replacement signs its target and ordered patch instead of a body.
      entryDocuments[indexedEntry.entryId] = isWorkshopReplacementEntry(indexedEntry.index)
        ? decodeCanonicalEntryJson(declared.path, bytes, dymodReplacementDocumentSchema)
        : decodeCanonicalEntryJson(
            declared.path,
            bytes,
            dymodEntryDocumentSchema(indexedEntry.index.type, 'contentVersion' in manifest.payload ? manifest.payload.contentVersion : 1),
          );
    } else {
      textFiles.set(declared.path, assertTextContent(declared.path, bytes));
    }
  }

  const semanticResult = validateDecodedManifestSemantics(manifest, entryDocuments);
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
  assertDependencyClosure(semanticResult.manifest, entryDocuments, verificationContext);
  return verificationContext;
}
