import 'server-only';

import { createHash } from 'node:crypto';

import { workshopReleaseResourceIssue } from '@daoyuan/domain/dymod/resource-inspector';
import {
  isWorkshopReplacementEntry,
} from '@daoyuan/domain/entry-content/facts';
import {
  buildWorkshopDymodReleaseAssetPathnameV1,
  buildWorkshopDymodReleaseAssetPathnameV2,
} from '@daoyuan/content/workshop-identity/release-object-pathname';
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
  dymodEntryDocumentSchema,
  dymodReplacementDocumentSchema,
  type DymodEntryDocumentV1,
  type DymodReplacementDocument,
} from '@daoyuan/domain/dymod/manifest-wire';
import {
  isActiveRelationTargetId,
  isHistoricalCardComponentId,
  resolvePrePublicationCandidate,
} from '@daoyuan/domain/resolution';
import { trustedCatalogSnapshotDataSchemaV2 } from '@daoyuan/domain/resolution/contracts';

import {
  compareDymodUtf8Paths,
  DymodArchiveError,
} from '@daoyuan/domain/dymod/archive-profile';

import type { DymodArchiveContentFile } from './zip/read';

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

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

export function sha256(bytes: Uint8Array): string {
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

  try {
    const issue = workshopReleaseResourceIssue(manifest.payload, id => entryDocuments[id], textFiles, assetIdByUrl);
    if (issue) throw new DymodArchiveError('RESOURCE_CLOSURE_INVALID', issue);
  } catch (error) {
    if (error instanceof DymodArchiveError) throw error;
    throw new DymodArchiveError(
      'RESOURCE_CLOSURE_INVALID',
      'Compiled Markdown or CSS resource references are not closed',
      { cause: error },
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

/** Both the ZIP reader and the build input snapshot supply bounded files in strict path order. */
export function assertFileInventory(
  manifest: DymodManifestWire,
  files: readonly DymodArchiveContentFile[],
): void {
  const declared = manifest.payload.files;
  if (declared.length !== files.length || files.some((file, index) => file.path !== declared[index].path)) {
    throw new DymodArchiveError('FILE_INVENTORY_INVALID', 'Archive content must exactly match manifest.payload.files');
  }
  for (const [index, { path, bytes }] of files.entries()) {
    const file = declared[index];
    if (bytes.byteLength !== file.byteLength || sha256(bytes) !== file.sha256) {
      throw new DymodArchiveError(
        'FILE_INTEGRITY_INVALID',
        `${path} does not match its declared length and SHA-256`,
      );
    }
  }
}

/** The caller has decoded the manifest and bound the file inventory to these bytes. */
export function assertDymodArchiveClosure(
  manifest: DymodManifestWire,
  files: readonly DymodArchiveContentFile[],
  verificationContext: DymodArchiveVerificationContextV1,
): void {
  if (manifest.payload.blobs.some((blob, index, blobs) => (
    index > 0 && compareDymodUtf8Paths(blobs[index - 1].blobId, blob.blobId) >= 0
  ))) {
    throw new DymodArchiveError(
      'SEMANTIC_CLOSURE_INVALID',
      'Manifest blobs must use strict UTF-8 lexicographic blobId order',
    );
  }

  const entryDocuments: Record<string, DymodEntryDocumentV1 | DymodReplacementDocument> = {};
  const indexedEntriesByPath = new Map(Object.entries(manifest.payload.entries).map(
    ([entryId, index]) => [index.path, { entryId, index }] as const,
  ));
  const textFiles = new Map<string, string>();
  for (const { path, bytes } of files) {
    const indexedEntry = indexedEntriesByPath.get(path);
    if (indexedEntry !== undefined) {
      // A replacement signs its target and ordered patch instead of a body.
      entryDocuments[indexedEntry.entryId] = isWorkshopReplacementEntry(indexedEntry.index)
        ? decodeCanonicalEntryJson(path, bytes, dymodReplacementDocumentSchema)
        : decodeCanonicalEntryJson(
            path,
            bytes,
            dymodEntryDocumentSchema(indexedEntry.index.type, 'contentVersion' in manifest.payload ? manifest.payload.contentVersion : 1),
          );
    } else {
      textFiles.set(path, assertTextContent(path, bytes));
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

}
