import type {
  DymodEntryDocumentV1,
  DymodReplacementDocument,
  DymodManifestWire,
} from '@daoyuan/domain/dymod/manifest-wire';
import { isDerivedWorkshopPackageIdentity } from '@daoyuan/content/workshop-identity';
import { isDymodArchiveEntryDocumentPath, isDymodArchivePayloadPath } from '@daoyuan/domain/dymod/archive-profile';
import { isNormalizedImageBlobId } from '@daoyuan/domain/normalized-image';
import { isExactWorkshopOrder, normalizeWorkshopEntryOrdering, replacementOwnerIssue } from '@daoyuan/domain/entry-content';
import {
  isWorkshopReplacementEntry,
  WORKSHOP_ENTRY_ORDERING_KEYS,
  workshopEntryOrderingKey,
} from '@daoyuan/domain/entry-content/facts';
import { classifyWorkshopSemverRange } from '@daoyuan/domain/mod-content/semver-policy';
import type { ValidationFindingV1 } from '@daoyuan/rules/findings';
import { locatorForManifestPath } from '@daoyuan/rules/findings/locators';

import { rulesEntryKind } from '../entry/kinds';

type ManifestSemanticIssueCode =
  | 'asset_blob_mismatch'
  | 'asset_path_duplicate'
  | 'asset_reference_missing'
  | 'blob_unreferenced'
  | 'blob_duplicate'
  | 'entry_default_mismatch'
  | 'entry_document_missing'
  | 'entry_document_unindexed'
  | 'entry_id_duplicate'
  | 'entry_path_mismatch'
  | 'file_inventory_invalid'
  | 'ordering_invalid'
  | 'package_identity_mismatch'
  | 'replacement_owner_dependency_missing'
  | 'replacement_self_target'
  | 'semver_prerelease_range';

type ManifestSemanticValidationResult =
  | Readonly<{ success: true; manifest: DymodManifestWire }>
  | Readonly<{ success: false; findings: readonly ValidationFindingV1[] }>;

function hasDuplicates(values: readonly string[]): boolean {
  return new Set(values).size !== values.length;
}

function entryIdFromPath(path: string): string | undefined {
  return path.match(/\/(entry_[^.]+)\.json$/)?.[1];
}

/**
 * The signed entry documents an archive decoded: each addition's body with its
 * signed kind and content version, and each replacement's target and edits.
 */
export type DecodedDymodEntryDocuments = Readonly<Record<string, DymodEntryDocumentV1 | DymodReplacementDocument>>;

/**
 * Validates only the semantic relationships visible in a decoded manifest and
 * its entry documents. This deliberately does not claim archive-closure
 * success: byte inventory, URL ownership, AST references, graph resolution,
 * canonical bytes, and signature verification belong to the publication
 * builder's full closure gate.
 */
export function validateDecodedManifestSemantics(
  manifest: DymodManifestWire,
  entryDocuments: DecodedDymodEntryDocuments,
): ManifestSemanticValidationResult {
  const { payload } = manifest;
  const findings: ValidationFindingV1[] = [];
  const addIssue = (
    code: ManifestSemanticIssueCode,
    path: readonly PropertyKey[],
    message: string,
  ) => findings.push({
    source: 'validation',
    ruleId: 'dymod.manifest.semantics',
    // V2 reads replacement entries: no ordering slot or switch of their own,
    // a signed replacement document and a direct dependency on the target owner.
    ruleVersion: '2',
    code,
    severity: 'error',
    message,
    locator: locatorForManifestPath(path),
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
      if (classifyWorkshopSemverRange(range) === 'prerelease') {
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

    const document = entryDocuments[entryId];
    if (document === undefined) {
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
      const owner = (document as DymodReplacementDocument).target.packageId;
      const issue = replacementOwnerIssue(payload.package.id, owner, Object.hasOwn(payload.dependencies, owner));
      if (issue === 'self-target') {
        addIssue(
          'replacement_self_target',
          ['entries', entryId, 'target', 'packageId'],
          'A replacement cannot target an entry of its own package',
        );
      } else if (issue === 'dependency-missing') {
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
    const facts = kind.signedDocument.describe(document as DymodEntryDocumentV1);
    for (const [imageIndex, imageUrl] of facts.imageUrls.entries()) {
      if (!assetIdByUrl.has(imageUrl)) {
        addIssue(
          'asset_reference_missing',
          ['entries', entryId, 'images', imageIndex, 'url'],
          'Entry image URL must resolve to an asset declared by this manifest',
        );
      }
    }
    if (facts.localId !== null && kind.signedDocument.localIdIssue !== null) {
      if (localIds.has(facts.localId)) {
        addIssue(
          'entry_id_duplicate',
          ['entries', entryId, ...kind.signedDocument.localIdIssue.path],
          kind.signedDocument.localIdIssue.message,
        );
      }
      localIds.add(facts.localId);
    }
    if (index.defaultEnabled !== facts.defaultEnabled) {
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
    if (!isExactWorkshopOrder(ordering[key], entryIds)) {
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
  if (!isExactWorkshopOrder(archivedEntryPaths, indexedEntryPaths)) {
    addIssue(
      'file_inventory_invalid',
      ['payload', 'files'],
      'Every indexed entry path must appear in files',
    );
  }
  const stylePaths = filePaths.filter((path) => path.endsWith('.css'));
  if (!isExactWorkshopOrder(payload.ordering.styleOrder, stylePaths)) {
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
