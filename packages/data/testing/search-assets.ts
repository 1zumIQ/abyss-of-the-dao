import fs from 'node:fs/promises';

import type { CatalogSearchAssets } from '@daoyuan/data/search';
import {
  decodeCatalogSearchArtifactResource,
  decodeCatalogSearchManifestResource
} from '@daoyuan/data/search';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import { catalogDataPackageRoot, generatedCatalogPath } from '@daoyuan/data/paths';
import { runPromise } from '@daoyuan/effect-kit/run';
import { catalogSearchRevisions } from '@daoyuan/data/search-metadata';

async function readGeneratedSearchResource(version: ConcreteVersionKey, name: string) {
  return Uint8Array.from(await fs.readFile(generatedCatalogPath(catalogDataPackageRoot, version, 'search', `${name}.json`)));
}

async function loadManifest(version: ConcreteVersionKey) {
  return runPromise(decodeCatalogSearchManifestResource(
    version,
    catalogSearchRevisions[version],
    await readGeneratedSearchResource(version, 'manifest'),
  ));
}

/** The generated search resources, read and verified as a deployment's asset store serves them. */
export const generatedCatalogSearchAssets: CatalogSearchAssets = Object.freeze({
  loadSearchRevision: async (version) => catalogSearchRevisions[version],
  loadManifest,
  loadArtifact: async (version, scope, kind, _request, manifest) => runPromise(decodeCatalogSearchArtifactResource(
    version,
    scope,
    kind,
    await readGeneratedSearchResource(version, `${scope}.${kind}`),
    manifest ?? (await loadManifest(version)).manifest,
  )),
});
