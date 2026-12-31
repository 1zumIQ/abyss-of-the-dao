import fs from 'node:fs/promises';

import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import {
  catalogChangelogCodec,
  datasetCharacterCodec,
  datasetFortuneIndexCodec,
  datasetIndexCodec,
  datasetLoreFileCodec,
  datasetLoreIndexCodec,
} from '@daoyuan/data/artifacts';
import { catalogDataPackageRoot, catalogSeriesPath, generatedCatalogPath } from '@daoyuan/data/paths';
import type { CatalogSource } from '@daoyuan/data/server/catalog';
import { termSummaryFileCodec } from '@daoyuan/data/term-summaries';

type ArtifactCodec<Data> = Readonly<{ decode(value: unknown): { data: Data } }>;

/** Decoded files, kept for the test process: the committed bytes never change under it. */
const decoded = new Map<string, Promise<unknown>>();

function readDecoded<Data>(pathname: string, codec: ArtifactCodec<Data>): Promise<Data> {
  let data = decoded.get(pathname) as Promise<Data> | undefined;
  if (data === undefined) {
    data = fs.readFile(pathname, 'utf8').then((text) => codec.decode(JSON.parse(text)).data);
    decoded.set(pathname, data);
  }
  return data;
}

function readArtifact<Data extends { sourceVersion: ConcreteVersionKey }>(
  version: ConcreteVersionKey,
  codec: ArtifactCodec<Data>,
  ...segments: string[]
): Promise<Data> {
  return readDecoded(generatedCatalogPath(catalogDataPackageRoot, version, ...segments), codec);
}

/**
 * The committed generated catalog read straight from its files: what the
 * builtin Wiki Datasets are produced from, so a test can compare a Dataset
 * source with it or read catalog content without producing Datasets.
 */
export const generatedCatalogSource: CatalogSource = Object.freeze({
  loadCatalogChangelog: async () => (
    await readDecoded(generatedCatalogPath(catalogDataPackageRoot, 'changelog.json'), catalogChangelogCodec)
  ).entries,
  loadDatasetIndex: (version) => readArtifact(version, datasetIndexCodec, 'index.json'),
  // The producer derives the gallery from these files when publishing the Dataset.
  loadGalleryCharacters: async () => null,
  loadDatasetCharacter: (version, id) => readArtifact(version, datasetCharacterCodec, 'characters', `${id}.json`),
  loadLoreIndex: (version) => readArtifact(version, datasetLoreIndexCodec, 'lore', 'index.json'),
  loadLoreEntry: (version, id) => readArtifact(version, datasetLoreFileCodec, 'lore', `${id}.json`),
  loadFortuneIndex: (version) => readArtifact(version, datasetFortuneIndexCodec, 'fortunes', 'index.json'),
  loadTermSummaryFile: (version) => readDecoded(catalogSeriesPath(version, 'term-summaries.json'), termSummaryFileCodec),
});
