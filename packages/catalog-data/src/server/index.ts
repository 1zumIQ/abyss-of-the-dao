import 'server-only';

import rawCatalogChangelog from '../../generated/catalog/changelog.json';
import {
  APPLAUSE_FEATURED_TOP_DATASET_FINGERPRINT,
  datasetIndexLoaders,
} from '../../generated/catalog/index-manifest';
import {
  datasetCharacterLoaders,
  datasetFortuneIndexLoaders,
  datasetLoreIndexLoaders,
  datasetLoreLoaders,
} from '../../generated/catalog/manifest';
import {
  catalogSearchArtifactLoaders,
  catalogSearchManifestLoaders,
} from '../../generated/catalog/search-manifest.mjs';
import { catalogSearchRevisions } from '@daoyuan/catalog-data/search-metadata';
import {
  catalogChangelogCodec,
  datasetCharacterCodec,
  datasetFortuneIndexCodec,
  datasetIndexCodec,
  datasetLoreFileCodec,
  datasetLoreIndexCodec,
  type CatalogChangelogArtifactEntry,
  type DatasetCharacterFile,
  type DatasetFortuneIndex,
  type DatasetIndex,
  type DatasetLoreFile,
  type DatasetLoreIndex,
} from '@daoyuan/catalog-data/artifacts';
import {
  normalizeRegisteredVersionKey,
  type ConcreteVersionKey,
} from '@daoyuan/catalog/versioning';
import {
  catalogSearchDocumentsCodec,
  catalogSearchManifestCodec,
  type CatalogSearchManifest,
  type CatalogSearchScope,
} from '@daoyuan/catalog/search';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { createHash } from 'node:crypto';

export {
  CATALOG_CHANGELOG_SCHEMA_VERSION,
  DATASET_CHARACTER_SCHEMA_VERSION,
  DATASET_FORTUNE_INDEX_SCHEMA_VERSION,
  DATASET_INDEX_SCHEMA_VERSION,
  DATASET_LORE_FILE_SCHEMA_VERSION,
  DATASET_LORE_INDEX_SCHEMA_VERSION,
} from '@daoyuan/catalog-data/artifacts';
export type {
  CatalogChangelogArtifactEntry,
  DatasetCharacterFile,
  DatasetFortuneIndex,
  DatasetIndex,
  DatasetLoreFile,
  DatasetLoreIndex,
} from '@daoyuan/catalog-data/artifacts';

/**
 * Hash of Catalog fields used to invalidate data-derived ranking snapshots.
 * The generated manifest stays private to this server boundary.
 */
export const CATALOG_DATASET_FINGERPRINT = APPLAUSE_FEATURED_TOP_DATASET_FINGERPRINT;

export function loadCatalogChangelog(): readonly CatalogChangelogArtifactEntry[] {
  const decoded = catalogChangelogCodec.safeDecode(rawCatalogChangelog);
  if (!decoded.success) throw new Error('Invalid generated Catalog changelog');
  return decoded.data.data.entries;
}

export function isDatasetIndex(value: unknown, version: ConcreteVersionKey): boolean {
  const decoded = datasetIndexCodec.safeDecode(value);
  return decoded.success && decoded.data.data.sourceVersion === version;
}

export function requireConcreteVersion(value: unknown): ConcreteVersionKey {
  const version = normalizeRegisteredVersionKey(value);
  if (!version) throw new Error('Invalid version');
  return version;
}

export async function loadDatasetIndex(version: ConcreteVersionKey): Promise<DatasetIndex> {
  const value: unknown = await datasetIndexLoaders[version]();
  const decoded = datasetIndexCodec.safeDecode(value);
  if (!decoded.success || decoded.data.data.sourceVersion !== version) {
    throw new Error(`Invalid dataset index for ${version}`);
  }
  return decoded.data.data;
}

export async function loadDatasetCharacter(
  version: ConcreteVersionKey,
  id: number,
): Promise<DatasetCharacterFile> {
  const loader = datasetCharacterLoaders[version]?.[id];
  if (!loader) throw new Error(`Missing dataset character ${id} for ${version}`);

  const value: unknown = await loader();
  const decoded = datasetCharacterCodec.safeDecode(value);
  if (
    !decoded.success
    || decoded.data.data.sourceVersion !== version
    || decoded.data.data.character.id !== id
  ) {
    throw new Error(`Invalid dataset character ${id} for ${version}`);
  }
  return decoded.data.data;
}

export async function loadLoreIndex(version: ConcreteVersionKey): Promise<DatasetLoreIndex> {
  const value: unknown = await datasetLoreIndexLoaders[version]();
  const decoded = datasetLoreIndexCodec.safeDecode(value);
  if (!decoded.success || decoded.data.data.sourceVersion !== version) {
    throw new Error(`Invalid lore index for ${version}`);
  }
  return decoded.data.data;
}

export async function loadLoreEntry(
  version: ConcreteVersionKey,
  id: number,
): Promise<DatasetLoreFile> {
  const loader = datasetLoreLoaders[version]?.[id];
  if (!loader) throw new Error(`Missing lore entry ${id} for ${version}`);

  const value: unknown = await loader();
  const decoded = datasetLoreFileCodec.safeDecode(value);
  if (
    !decoded.success
    || decoded.data.data.sourceVersion !== version
    || decoded.data.data.entry.id !== id
  ) {
    throw new Error(`Invalid lore entry ${id} for ${version}`);
  }
  return decoded.data.data;
}

export async function loadFortuneIndex(version: ConcreteVersionKey): Promise<DatasetFortuneIndex> {
  const value: unknown = await datasetFortuneIndexLoaders[version]();
  const decoded = datasetFortuneIndexCodec.safeDecode(value);
  if (!decoded.success || decoded.data.data.sourceVersion !== version) {
    throw new Error(`Invalid fortune index for ${version}`);
  }
  return decoded.data.data;
}

export type CatalogSearchArtifactKind = 'orama' | 'legacy';

export type CatalogSearchResource = Readonly<{
  value: unknown;
  bytes: string;
  sha256: `sha256:${string}`;
}>;

function searchResource(value: unknown): CatalogSearchResource {
  const bytes = canonicalizeJson(value);
  return Object.freeze({
    value,
    bytes,
    sha256: `sha256:${createHash('sha256').update(bytes, 'utf8').digest('hex')}`,
  });
}

export async function loadCatalogSearchManifest(
  version: ConcreteVersionKey,
): Promise<Readonly<{
  manifest: CatalogSearchManifest;
  resource: CatalogSearchResource;
}>> {
  const value: unknown = await catalogSearchManifestLoaders[version]();
  const decoded = catalogSearchManifestCodec.safeDecode(value);
  if (
    !decoded.success
    || decoded.data.data.sourceVersion !== version
    || decoded.data.data.searchRevision !== catalogSearchRevisions[version]
  ) {
    throw new Error(`Invalid Catalog search manifest for ${version}`);
  }
  return Object.freeze({
    manifest: decoded.data,
    resource: searchResource(value),
  });
}

export async function loadCatalogSearchArtifact(
  version: ConcreteVersionKey,
  scope: CatalogSearchScope,
  kind: CatalogSearchArtifactKind,
): Promise<CatalogSearchResource> {
  const [{ manifest }, value] = await Promise.all([
    loadCatalogSearchManifest(version),
    catalogSearchArtifactLoaders[version][scope][kind](),
  ]);
  const resource = searchResource(value);
  const expected = manifest.data.scopes[scope].artifacts[kind].sha256;
  if (resource.sha256 !== expected) {
    throw new Error(`Invalid Catalog search ${scope}.${kind} hash for ${version}`);
  }
  if (kind === 'legacy') {
    const decoded = catalogSearchDocumentsCodec.safeDecode(value);
    if (
      !decoded.success
      || decoded.data.data.sourceVersion !== version
      || decoded.data.data.generatedAt !== manifest.data.generatedAt
      || decoded.data.data.scope !== scope
      || decoded.data.data.documentSetHash
        !== manifest.data.scopes[scope].documentSetHash
    ) {
      throw new Error(`Invalid Catalog search ${scope}.legacy payload for ${version}`);
    }
  }
  return resource;
}
