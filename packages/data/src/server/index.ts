import 'server-only';

import type { CatalogSearchManifest } from '@daoyuan/search/contracts';

import rawCatalogChangelog from '../../generated/catalog/changelog.json';
import { datasetIndexLoaders } from '../../generated/catalog/index-manifest';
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
import { catalogSearchRevisions } from '@daoyuan/data/search-metadata';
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
} from '@daoyuan/data/artifacts';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import {
  decodeCatalogSearchArtifactResource,
  decodeCatalogSearchManifestResource
} from '@daoyuan/data/search';
import {
  type CatalogSearchArtifactKind,
  type CatalogSearchArtifactResource,
} from '@daoyuan/search/resource';
import {
  type CatalogSearchScope
} from '@daoyuan/content/search';

import type { CatalogSource } from '@daoyuan/data/server/catalog';
import { loadGeneratedTermSummaryFile } from './term-summaries';

export {
  CATALOG_CHANGELOG_SCHEMA_VERSION,
  DATASET_CHARACTER_SCHEMA_VERSION,
  DATASET_FORTUNE_INDEX_SCHEMA_VERSION,
  DATASET_INDEX_SCHEMA_VERSION,
  DATASET_LORE_FILE_SCHEMA_VERSION,
  DATASET_LORE_INDEX_SCHEMA_VERSION,
} from '@daoyuan/data/artifacts';
export type {
  CatalogChangelogArtifactEntry,
  DatasetCharacterFile,
  DatasetFortuneIndex,
  DatasetIndex,
  DatasetLoreFile,
  DatasetLoreIndex,
} from '@daoyuan/data/artifacts';

function decodeFailure(message: string, cause: unknown): Error {
  return Object.assign(new Error(message, { cause }), { reason: 'decode-failed' });
}

/** Records only the identities; never the decoded generated data. */
function identityMismatch(message: string, expected: object, actual: object): Error {
  return Object.assign(new Error(message), { reason: 'identity-mismatch', expected, actual });
}

function loadCatalogChangelog(): readonly CatalogChangelogArtifactEntry[] {
  const decoded = catalogChangelogCodec.safeDecode(rawCatalogChangelog);
  if (!decoded.success) throw decodeFailure('Invalid generated Catalog changelog', decoded.error);
  return decoded.data.data.entries;
}

export async function loadDatasetIndex(version: ConcreteVersionKey): Promise<DatasetIndex> {
  const value: unknown = await datasetIndexLoaders[version]();
  const decoded = datasetIndexCodec.safeDecode(value);
  if (!decoded.success) throw decodeFailure(`Invalid dataset index for ${version}`, decoded.error);
  if (decoded.data.data.sourceVersion !== version) {
    throw identityMismatch(
      `Invalid dataset index for ${version}`,
      { sourceVersion: version },
      { sourceVersion: decoded.data.data.sourceVersion },
    );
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
  if (!decoded.success) throw decodeFailure(`Invalid dataset character ${id} for ${version}`, decoded.error);
  if (
    decoded.data.data.sourceVersion !== version
    || decoded.data.data.character.id !== id
  ) {
    throw identityMismatch(
      `Invalid dataset character ${id} for ${version}`,
      { sourceVersion: version, id },
      { sourceVersion: decoded.data.data.sourceVersion, id: decoded.data.data.character.id },
    );
  }
  return decoded.data.data;
}

export async function loadLoreIndex(version: ConcreteVersionKey): Promise<DatasetLoreIndex> {
  const value: unknown = await datasetLoreIndexLoaders[version]();
  const decoded = datasetLoreIndexCodec.safeDecode(value);
  if (!decoded.success) throw decodeFailure(`Invalid lore index for ${version}`, decoded.error);
  if (decoded.data.data.sourceVersion !== version) {
    throw identityMismatch(
      `Invalid lore index for ${version}`,
      { sourceVersion: version },
      { sourceVersion: decoded.data.data.sourceVersion },
    );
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
  if (!decoded.success) throw decodeFailure(`Invalid lore entry ${id} for ${version}`, decoded.error);
  if (
    decoded.data.data.sourceVersion !== version
    || decoded.data.data.entry.id !== id
  ) {
    throw identityMismatch(
      `Invalid lore entry ${id} for ${version}`,
      { sourceVersion: version, id },
      { sourceVersion: decoded.data.data.sourceVersion, id: decoded.data.data.entry.id },
    );
  }
  return decoded.data.data;
}

export async function loadFortuneIndex(version: ConcreteVersionKey): Promise<DatasetFortuneIndex> {
  const value: unknown = await datasetFortuneIndexLoaders[version]();
  const decoded = datasetFortuneIndexCodec.safeDecode(value);
  if (!decoded.success) throw decodeFailure(`Invalid fortune index for ${version}`, decoded.error);
  if (decoded.data.data.sourceVersion !== version) {
    throw identityMismatch(
      `Invalid fortune index for ${version}`,
      { sourceVersion: version },
      { sourceVersion: decoded.data.data.sourceVersion },
    );
  }
  return decoded.data.data;
}

/**
 * One decode per version for the isolate's lifetime. The generated bytes are
 * compiled into this deployment and never change under it, so this memo
 * cannot serve another revision; published Datasets are never memoized here.
 * A failed decode is not kept.
 */
function decodedOncePerVersion<Value>(
  load: (version: ConcreteVersionKey) => Promise<Value>,
): (version: ConcreteVersionKey) => Promise<Value> {
  const decoded = new Map<ConcreteVersionKey, Promise<Value>>();
  return (version) => {
    const existing = decoded.get(version);
    if (existing !== undefined) return existing;
    const pending = load(version);
    decoded.set(version, pending);
    pending.catch(() => {
      if (decoded.get(version) === pending) decoded.delete(version);
    });
    return pending;
  };
}

/**
 * The generated catalog compiled into this deployment, as a catalog source.
 * Its version indexes decode once; callers treat every value as read-only,
 * as they do for the shared values of published Datasets. The loaders above
 * remain for build-time users of the generated files.
 */
export const generatedCatalogSource: CatalogSource = Object.freeze({
  loadCatalogChangelog: async () => loadCatalogChangelog(),
  loadDatasetIndex: decodedOncePerVersion(loadDatasetIndex),
  loadDatasetCharacter,
  loadLoreIndex: decodedOncePerVersion(loadLoreIndex),
  loadLoreEntry,
  loadFortuneIndex: decodedOncePerVersion(loadFortuneIndex),
  loadTermSummaryFile: loadGeneratedTermSummaryFile,
});

export async function loadCatalogSearchManifest(
  version: ConcreteVersionKey,
): ReturnType<typeof decodeCatalogSearchManifestResource> {
  const loaded: unknown = await catalogSearchManifestLoaders[version]();
  return decodeCatalogSearchManifestResource(
    version,
    catalogSearchRevisions[version],
    loaded,
  );
}

export async function loadCatalogSearchArtifact(
  version: ConcreteVersionKey,
  scope: CatalogSearchScope,
  kind: CatalogSearchArtifactKind,
  manifest?: CatalogSearchManifest,
): Promise<CatalogSearchArtifactResource> {
  const [loadedManifest, loaded] = await Promise.all([
    manifest ?? loadCatalogSearchManifest(version).then((result) => result.manifest),
    catalogSearchArtifactLoaders[version][scope][kind](),
  ]);
  return decodeCatalogSearchArtifactResource(
    version,
    scope,
    kind,
    loaded,
    loadedManifest,
  );
}
