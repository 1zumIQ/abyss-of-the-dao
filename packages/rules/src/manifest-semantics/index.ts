import { isDymodArchivePayloadPath } from '@daoyuan/domain/dymod/archive-profile';
import {
  workshopDymodCharacterEntrySchemaV1,
  workshopDymodWorldbookEntitySchemaV1,
} from '@daoyuan/domain/dymod/contracts';

import {
  regexEntrySchemaV1,
  scriptEntrySchemaV1,
  type WorldbookEntryV1,
} from '@daoyuan/domain/mod-content/entries';
import {
  dymodManifestWireSchema,
  type DymodManifestWire,
} from '@daoyuan/domain/mod-content/manifest';
import {
  assetIdSchema,
  entryIdSchema,
  labelSchema,
} from '@daoyuan/domain/mod-content/primitives';
import { hasExplicitPrereleaseComparator } from '@daoyuan/domain/mod-content/semver-policy';
import {
  type ValidationFindingV1,
  type ValidationLocatorV1,
} from '@daoyuan/rules/findings';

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
  | 'semver_prerelease_range';

type ManifestSemanticValidationResult =
  | Readonly<{ success: true; manifest: DymodManifestWire }>
  | Readonly<{ success: false; findings: readonly ValidationFindingV1[] }>;

// Manifest v1/v2 schemas never admit `scripts/` paths; v3 adds them.
const archiveEntryPath = /^(?:worldbooks|characters|regex|scripts)\/entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/;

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
    && labelSchema.safeParse(targetId).success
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
  return actual.length === expected.length
    && !hasDuplicates(actual)
    && actual.every((value) => expected.includes(value));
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
  const { payload } = manifest;
  const findings: ValidationFindingV1[] = [];
  const addIssue = (
    code: ManifestSemanticIssueCode,
    path: readonly (string | number)[],
    message: string,
  ) => findings.push({
    source: 'validation',
    ruleId: 'dymod.manifest.semantics',
    ruleVersion: '1',
    code,
    severity: 'error',
    message,
    locator: locatorFromPath(path),
    relatedLocators: [],
  });

  if (payload.package.type === 'dlc') {
    if (payload.package.id !== `dlc:${payload.package.name}`) {
      addIssue(
        'package_identity_mismatch',
        ['payload', 'package', 'id'],
        'DLC id must be derived from its name',
      );
    }
  } else {
    const expectedNamePrefix = `${payload.package.publisherId}.`;
    if (
      !payload.package.name.startsWith(expectedNamePrefix)
      || payload.package.id !== `mod:${payload.package.name}`
    ) {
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

  const worldbookEntryIds: string[] = [];
  const regexEntryIds: string[] = [];
  const scriptEntryIds: string[] = [];
  const worldbookNumericIds = new Set<number>();
  const regexUuids = new Set<string>();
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

    if (index.type === 'script') {
      scriptEntryIds.push(entryId);
      const parsedScript = scriptEntrySchemaV1.safeParse(rawDocument);
      if (!parsedScript.success) {
        for (const issue of parsedScript.error.issues) {
          addIssue(
            'entry_content_invalid',
            ['entries', entryId, ...normalizeIssuePath(issue.path)],
            issue.message,
          );
        }
        continue;
      }
      if (index.defaultEnabled !== parsedScript.data.enabled) {
        addIssue(
          'entry_default_mismatch',
          ['payload', 'entries', entryId, 'defaultEnabled'],
          'Script defaultEnabled must be derived from enabled',
        );
      }
      continue;
    }

    if (index.type === 'regex') {
      regexEntryIds.push(entryId);
      const parsedEntry = regexEntrySchemaV1.safeParse(rawDocument);
      if (!parsedEntry.success) {
        for (const issue of parsedEntry.error.issues) {
          addIssue(
            'entry_content_invalid',
            ['entries', entryId, ...normalizeIssuePath(issue.path)],
            issue.message,
          );
        }
        continue;
      }
      if (regexUuids.has(parsedEntry.data.id)) {
        addIssue(
          'entry_id_duplicate',
          ['entries', entryId, 'id'],
          'Regex UUIDs must be unique within a release',
        );
      }
      regexUuids.add(parsedEntry.data.id);
      if (index.defaultEnabled !== !parsedEntry.data.disabled) {
        addIssue(
          'entry_default_mismatch',
          ['payload', 'entries', entryId, 'defaultEnabled'],
          'Regex defaultEnabled must be derived from disabled',
        );
      }
      continue;
    }

    worldbookEntryIds.push(entryId);
    const entrySchema = index.type === 'character'
      ? workshopDymodCharacterEntrySchemaV1
      : workshopDymodWorldbookEntitySchemaV1;
    const parsedEntity = entrySchema.safeParse(rawDocument);
    if (!parsedEntity.success) {
      for (const issue of parsedEntity.error.issues) {
        addIssue(
          'entry_content_invalid',
          ['entries', entryId, ...normalizeIssuePath(issue.path)],
          issue.message,
        );
      }
      continue;
    }
    const worldbook: WorldbookEntryV1 = parsedEntity.data.worldbook;
    for (const [imageIndex, image] of parsedEntity.data.images.entries()) {
      if (!assetIdByUrl.has(image.url)) {
        addIssue(
          'asset_reference_missing',
          ['entries', entryId, 'images', imageIndex, 'url'],
          'Entry image URL must resolve to an asset declared by this manifest',
        );
      }
    }
    if (worldbookNumericIds.has(worldbook.id)) {
      addIssue(
        'entry_id_duplicate',
        ['entries', entryId, 'worldbook', 'id'],
        'Worldbook numeric IDs must be unique across Worldbook and Character entries',
      );
    }
    worldbookNumericIds.add(worldbook.id);
    if (index.defaultEnabled !== worldbook.enabled) {
      addIssue(
        'entry_default_mismatch',
        ['payload', 'entries', entryId, 'defaultEnabled'],
        'Worldbook defaultEnabled must be derived from enabled',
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

  if (!sameMembers(payload.ordering.worldbookOrder, worldbookEntryIds)) {
    addIssue(
      'ordering_invalid',
      ['payload', 'ordering', 'worldbookOrder'],
      'worldbookOrder must be a complete, duplicate-free permutation',
    );
  }
  if (!sameMembers(payload.ordering.regexOrder, regexEntryIds)) {
    addIssue(
      'ordering_invalid',
      ['payload', 'ordering', 'regexOrder'],
      'regexOrder must be a complete, duplicate-free permutation',
    );
  }
  const scriptOrder = 'scriptOrder' in payload.ordering ? payload.ordering.scriptOrder : [];
  if (!sameMembers(scriptOrder, scriptEntryIds)) {
    addIssue(
      'ordering_invalid',
      ['payload', 'ordering', 'scriptOrder'],
      'scriptOrder must be a complete, duplicate-free permutation',
    );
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
  const archivedEntryPaths = filePaths.filter((path) => archiveEntryPath.test(path));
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
    if (blob.blobId !== `sha256:${blob.sha256}`) {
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
  if (hasDuplicates(assetBlobIds)) {
    addIssue(
      'asset_blob_mismatch',
      ['payload', 'assets'],
      'V1 requires a one-to-one asset-to-blob mapping',
    );
  }
  for (const [assetId, asset] of Object.entries(payload.assets)) {
    if (!blobIds.includes(asset.blobId)) {
      addIssue(
        'asset_blob_mismatch',
        ['payload', 'assets', assetId, 'blobId'],
        'Asset must reference a blob declared by this manifest',
      );
    }
  }

  for (const blobId of blobIds) {
    if (!assetBlobIds.includes(blobId)) {
      addIssue(
        'blob_unreferenced',
        ['blobs', payload.blobs.findIndex((blob) => blob.blobId === blobId)],
        'Every declared blob must be referenced by exactly one asset',
      );
    }
  }

  return findings.length === 0
    ? { success: true, manifest }
    : { success: false, findings };
}
