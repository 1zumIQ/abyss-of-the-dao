import {
  dymodReplacementDocumentSchema,
  type DymodEntryDocumentV1,
  type DymodReplacementDocument,
} from '@daoyuan/domain/dymod/manifest-wire';
import { isDerivedWorkshopPackageIdentity } from '@daoyuan/content/workshop-identity';
import { isDymodArchiveEntryDocumentPath, isDymodArchivePayloadPath } from '@daoyuan/domain/dymod/archive-profile';
import { isNormalizedImageBlobId } from '@daoyuan/domain/normalized-image';
import { normalizeWorkshopEntryOrdering } from '@daoyuan/domain/entry-content';
import {
  isWorkshopReplacementEntry,
  WORKSHOP_ENTRY_ORDERING_KEYS,
  workshopEntryOrderingKey,
} from '@daoyuan/domain/entry-content/facts';
import {
  dymodManifestWireSchema,
  type DymodManifestWire,
} from '@daoyuan/domain/mod-content/manifest';
import { assetIdSchema, entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { hasExplicitPrereleaseComparator } from '@daoyuan/domain/mod-content/semver-policy';
import {
  type ValidationFindingV1,
  type ValidationLocatorV1,
} from '@daoyuan/rules/findings';

import { rulesEntryKind, type RulesEntryKind } from '../entry/kinds';

type ManifestSemanticIssueCode =
  | 'asset_blob_mismatch'
  | 'asset_path_duplicate'
  | 'asset_reference_missing'
  | 'blob_unreferenced'
  | 'blob_duplicate'
  | 'entry_content_invalid'
  | 'entry_default_mismatch'
  | 'entry_document_missing'
  | 'entry_document_unindexed'
  | 'entry_id_duplicate'
  | 'entry_path_mismatch'
  | 'file_inventory_invalid'
  | 'manifest_invalid'
  | 'ordering_invalid'
  | 'package_identity_mismatch'
  | 'replacement_owner_dependency_missing'
  | 'replacement_self_target'
  | 'semver_prerelease_range';

type ManifestSemanticValidationResult =
  | Readonly<{ success: true; manifest: DymodManifestWire }>
  | Readonly<{ success: false; findings: readonly ValidationFindingV1[] }>;


function normalizeIssuePath(path: readonly PropertyKey[]): (string | number)[] {
  return path.map((segment) => typeof segment === 'symbol' ? String(segment) : segment);
}

function encodePointerSegment(segment: string | number): string {
  return String(segment).replaceAll('~', '~0').replaceAll('/', '~1');
}

function pointerFrom(path: readonly (string | number)[]): string {
  return path.length === 0 ? '' : `/${path.map(encodePointerSegment).join('/')}`;
}

function locatorFromPath(path: readonly (string | number)[]): ValidationLocatorV1 {
  const normalizedPath = path[0] === 'payload' ? path.slice(1) : path;
  const [area, targetId, ...rest] = normalizedPath;
  if (
    area === 'entries'
    && typeof targetId === 'string'
    && entryIdSchema.safeParse(targetId).success
  ) {
    return {
      area: 'entries',
      target: { kind: 'entry', entryId: targetId },
      pointer: pointerFrom(rest),
    };
  }
  if (
    area === 'assets'
    && typeof targetId === 'string'
    && assetIdSchema.safeParse(targetId).success
  ) {
    return {
      area: 'assets',
      target: { kind: 'asset', assetId: targetId },
      pointer: pointerFrom(rest),
    };
  }
  if (
    (area === 'dependencies' || area === 'conflicts')
    && typeof targetId === 'string'
    && workshopNormalizedLabelSchema.safeParse(targetId).success
  ) {
    return {
      area: 'relations',
      target: {
        kind: 'relation',
        relation: area === 'dependencies' ? 'dependency' : 'conflict',
        targetId,
      },
      pointer: pointerFrom(rest),
    };
  }
  return {
    area: area === 'version' ? 'version' : 'package',
    target: { kind: 'package' },
    pointer: pointerFrom(normalizedPath),
  };
}

function hasDuplicates(values: readonly string[]): boolean {
  return new Set(values).size !== values.length;
}

function sameMembers(actual: readonly string[], expected: readonly string[]): boolean {
  if (actual.length !== expected.length || hasDuplicates(actual)) return false;
  const expectedSet = new Set(expected);
  return actual.every((value) => expectedSet.has(value));
}

function entryIdFromPath(path: string): string | undefined {
  return path.match(/\/(entry_[^.]+)\.json$/)?.[1];
}

/**
 * Validates only the semantic relationships visible in a decoded manifest and
 * its entry documents. This deliberately does not claim archive-closure
 * success: byte inventory, URL ownership, AST references, graph resolution,
 * canonical bytes, and signature verification belong to the publication
 * builder's full closure gate.
 */
export function validateManifestSemanticsV1(
  manifestValue: unknown,
  entryDocuments: Readonly<Record<string, unknown>>,
): ManifestSemanticValidationResult {
  const parsedManifest = dymodManifestWireSchema.safeParse(manifestValue);
  if (!parsedManifest.success) {
    return {
      success: false,
      findings: parsedManifest.error.issues.map((issue): ValidationFindingV1 => ({
        source: 'validation',
        ruleId: 'dymod.manifest.schema',
        ruleVersion: '1',
        code: 'manifest_invalid',
        severity: 'error',
        message: issue.message,
        locator: locatorFromPath(normalizeIssuePath(issue.path)),
        relatedLocators: [],
      })),
    };
  }

  const manifest = parsedManifest.data;
  const version = 'contentVersion' in manifest.payload ? manifest.payload.contentVersion : 1;
  return validateRelationships(
    manifest,
    entryDocuments,
    (kind, document) => kind.signedDocument.parse(document, version),
    (document) => {
      const parsed = dymodReplacementDocumentSchema.safeParse(document);
      return parsed.success ? { success: true, document: parsed.data } : { success: false, issues: parsed.error.issues };
    },
  );
}

/**
 * The signed entry documents an archive decoded: each addition's body with its
 * signed kind and content version, and each replacement's `{ target, patch }`.
 */
export type DecodedDymodEntryDocuments = Readonly<Record<string, DymodEntryDocumentV1 | DymodReplacementDocument>>;

/** The archive has decoded each document with its signed kind, operation and content version. */
export function validateDecodedManifestSemantics(
  manifest: DymodManifestWire,
  entryDocuments: DecodedDymodEntryDocuments,
): ManifestSemanticValidationResult {
  return validateRelationships(
    manifest,
    entryDocuments,
    (kind, document) => kind.signedDocument.fromDecoded(document as DymodEntryDocumentV1),
    (document) => ({ success: true, document: document as DymodReplacementDocument }),
  );
}

type SignedKind = RulesEntryKind<DymodManifestWire['payload']['entries'][string]['type']>;

type ReplacementDocumentRead =
  | Readonly<{ success: true; document: DymodReplacementDocument }>
  | Readonly<{ success: false; issues: readonly Readonly<{ path: readonly PropertyKey[]; message: string }>[] }>;

function validateRelationships<Document>(
  manifest: DymodManifestWire,
  entryDocuments: Readonly<Record<string, Document>>,
  readDocument: (
    kind: SignedKind,
    document: Document,
  ) => ReturnType<SignedKind['signedDocument']['parse']>,
  readReplacement: (document: Document) => ReplacementDocumentRead,
): ManifestSemanticValidationResult {
  const { payload } = manifest;
  const findings: ValidationFindingV1[] = [];
  const addIssue = (
    code: ManifestSemanticIssueCode,
    path: readonly (string | number)[],
    message: string,
  ) => findings.push({
    source: 'validation',
    ruleId: 'dymod.manifest.semantics',
    // V2 reads replacement entries: no ordering slot or switch of their own,
    // a `{ target, patch }` document and a direct dependency on the target owner.
    ruleVersion: '2',
    code,
    severity: 'error',
    message,
    locator: locatorFromPath(path),
    relatedLocators: [],
  });

  if (!isDerivedWorkshopPackageIdentity(payload.package)) {
    if (payload.package.type === 'dlc') {
      addIssue(
        'package_identity_mismatch',
        ['payload', 'package', 'id'],
        'DLC id must be derived from its name',
      );
    } else {
      addIssue(
        'package_identity_mismatch',
        ['payload', 'package'],
        'MOD name and id must be derived from its publisher identity',
      );
    }
  }

  for (const [relation, ranges] of [
    ['dependencies', payload.dependencies],
    ['conflicts', payload.conflicts],
  ] as const) {
    for (const [targetId, range] of Object.entries(ranges)) {
      if (hasExplicitPrereleaseComparator(range)) {
        addIssue(
          'semver_prerelease_range',
          ['payload', relation, targetId],
          'Release relationships cannot contain prerelease comparators',
        );
      }
    }
  }

  const entryIdsByOrdering = new Map(WORKSHOP_ENTRY_ORDERING_KEYS.map((key) => [key, [] as string[]]));
  // Worldbook numeric IDs and Regex UUIDs never compare equal across kinds.
  const localIds = new Set<number | string>();
  const blobsById = new Map(payload.blobs.map((blob) => [blob.blobId, blob]));
  const assetIdByUrl = new Map(Object.entries(payload.assets).flatMap(
    ([assetId, asset]) => {
      const blob = blobsById.get(asset.blobId);
      return blob === undefined ? [] : [[blob.url, assetId] as const];
    },
  ));

  for (const [entryId, index] of Object.entries(payload.entries)) {
    if (entryIdFromPath(index.path) !== entryId) {
      addIssue(
        'entry_path_mismatch',
        ['payload', 'entries', entryId, 'path'],
        'Entry path must contain the indexed entryId',
      );
    }

    const rawDocument = entryDocuments[entryId];
    if (rawDocument === undefined) {
      addIssue(
        'entry_document_missing',
        ['payload', 'entries', entryId],
        'Indexed entry document is missing',
      );
      continue;
    }

    if (isWorkshopReplacementEntry(index)) {
      // A replacement has no ordering slot, switch or local ID of its own:
      // its target keeps them. It patches an entry of another owner, which
      // its package depends on directly.
      const replacement = readReplacement(rawDocument);
      if (!replacement.success) {
        for (const issue of replacement.issues) {
          addIssue(
            'entry_content_invalid',
            ['entries', entryId, ...normalizeIssuePath(issue.path)],
            issue.message,
          );
        }
        continue;
      }
      const owner = replacement.document.target.packageId;
      if (owner === payload.package.id) {
        addIssue(
          'replacement_self_target',
          ['entries', entryId, 'target', 'packageId'],
          'A replacement cannot target an entry of its own package',
        );
      } else if (!Object.hasOwn(payload.dependencies, owner)) {
        addIssue(
          'replacement_owner_dependency_missing',
          ['entries', entryId, 'target', 'packageId'],
          'A replacement requires a direct dependency on its target owner',
        );
      }
      continue;
    }

    const kind = rulesEntryKind(index.type);
    entryIdsByOrdering.get(workshopEntryOrderingKey(index.type))?.push(entryId);
    const document = readDocument(kind, rawDocument);
    if (!document.success) {
      for (const issue of document.issues) {
        addIssue(
          'entry_content_invalid',
          ['entries', entryId, ...normalizeIssuePath(issue.path)],
          issue.message,
        );
      }
      continue;
    }
    for (const [imageIndex, imageUrl] of document.imageUrls.entries()) {
      if (!assetIdByUrl.has(imageUrl)) {
        addIssue(
          'asset_reference_missing',
          ['entries', entryId, 'images', imageIndex, 'url'],
          'Entry image URL must resolve to an asset declared by this manifest',
        );
      }
    }
    if (document.localId !== null && kind.signedDocument.localIdIssue !== null) {
      if (localIds.has(document.localId)) {
        addIssue(
          'entry_id_duplicate',
          ['entries', entryId, ...kind.signedDocument.localIdIssue.path],
          kind.signedDocument.localIdIssue.message,
        );
      }
      localIds.add(document.localId);
    }
    if (index.defaultEnabled !== document.defaultEnabled) {
      addIssue(
        'entry_default_mismatch',
        ['payload', 'entries', entryId, 'defaultEnabled'],
        kind.signedDocument.defaultEnabledMessage,
      );
    }
  }

  for (const entryId of Object.keys(entryDocuments)) {
    if (!(entryId in payload.entries)) {
      addIssue(
        'entry_document_unindexed',
        ['entries', entryId],
        'Entry document does not have a manifest index entry',
      );
    }
  }

  const ordering = normalizeWorkshopEntryOrdering(payload.ordering);
  for (const [key, entryIds] of entryIdsByOrdering) {
    if (!sameMembers(ordering[key], entryIds)) {
      addIssue(
        'ordering_invalid',
        ['payload', 'ordering', key],
        `${key} must be a complete, duplicate-free permutation`,
      );
    }
  }

  const filePaths = payload.files.map((file) => file.path);
  const sortedFilePaths = [...filePaths].sort();
  if (
    hasDuplicates(filePaths)
    || filePaths.some((path) => !isDymodArchivePayloadPath(path))
    || filePaths.some((path, index) => path !== sortedFilePaths[index])
  ) {
    addIssue(
      'file_inventory_invalid',
      ['payload', 'files'],
      'Files must be a unique, sorted list of supported archive paths',
    );
  }

  const indexedEntryPaths = Object.values(payload.entries).map((entry) => entry.path);
  // Manifest v1/v2 schemas never admit `scripts/` paths; v3 adds them.
  const archivedEntryPaths = filePaths.filter(isDymodArchiveEntryDocumentPath);
  if (!sameMembers(archivedEntryPaths, indexedEntryPaths)) {
    addIssue(
      'file_inventory_invalid',
      ['payload', 'files'],
      'Every indexed entry path must appear in files',
    );
  }
  const stylePaths = filePaths.filter((path) => path.endsWith('.css'));
  if (!sameMembers(payload.ordering.styleOrder, stylePaths)) {
    addIssue(
      'ordering_invalid',
      ['payload', 'ordering', 'styleOrder'],
      'styleOrder must be a complete, duplicate-free CSS permutation',
    );
  }

  const blobIds = payload.blobs.map((blob) => blob.blobId);
  const blobHashes = payload.blobs.map((blob) => blob.sha256);
  const blobUrls = payload.blobs.map((blob) => blob.url);
  if (hasDuplicates(blobIds) || hasDuplicates(blobHashes) || hasDuplicates(blobUrls)) {
    addIssue(
      'blob_duplicate',
      ['payload', 'blobs'],
      'Blob IDs, hashes, and URLs must each be unique',
    );
  }
  payload.blobs.forEach((blob, index) => {
    if (!isNormalizedImageBlobId(blob)) {
      addIssue(
        'asset_blob_mismatch',
        ['payload', 'blobs', index, 'blobId'],
        'blobId must be derived from sha256',
      );
    }
  });

  const assetPaths = Object.values(payload.assets).map((asset) => asset.path);
  const assetBlobIds = Object.values(payload.assets).map((asset) => asset.blobId);
  if (hasDuplicates(assetPaths)) {
    addIssue(
      'asset_path_duplicate',
      ['payload', 'assets'],
      'Asset paths must be unique within a release',
    );
  }
  const referencedBlobs = new Set(assetBlobIds);
  if (referencedBlobs.size !== assetBlobIds.length) {
    addIssue(
      'asset_blob_mismatch',
      ['payload', 'assets'],
      'V1 requires a one-to-one asset-to-blob mapping',
    );
  }
  for (const [assetId, asset] of Object.entries(payload.assets)) {
    if (!blobsById.has(asset.blobId)) {
      addIssue(
        'asset_blob_mismatch',
        ['payload', 'assets', assetId, 'blobId'],
        'Asset must reference a blob declared by this manifest',
      );
    }
  }

  const firstUnreferenced = new Map<string, number>();
  for (const [index, blobId] of blobIds.entries()) {
    if (!referencedBlobs.has(blobId)) {
      const firstIndex = firstUnreferenced.get(blobId) ?? index;
      firstUnreferenced.set(blobId, firstIndex);
      addIssue(
        'blob_unreferenced',
        ['blobs', firstIndex],
        'Every declared blob must be referenced by exactly one asset',
      );
    }
  }

  return findings.length === 0
    ? { success: true, manifest }
    : { success: false, findings };
}
