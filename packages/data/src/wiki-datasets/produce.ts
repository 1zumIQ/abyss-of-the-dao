import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import { CATALOG_SEARCH_SCOPES } from '@daoyuan/content/search/keys';
import { REGISTERED_VERSION_KEYS, type ConcreteVersionKey } from '@daoyuan/content/versioning';
import {
  WIKI_DATASET_RESOURCES,
  WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  wikiEntryDocumentCodec,
  type WikiDatasetEntrySummary,
  type WikiDatasetManifest,
  type WikiDatasetResourceReference,
  type WikiDatasetSearchReference,
  type WikiEntryDocument,
  type WikiEntryOwnSource,
} from '@daoyuan/content/wiki-dataset';
import {
  builtinWikiDatasetId,
  builtinWikiEntryId,
  builtinWikiEntryNumber,
  characterTermRecordId,
  loreTermRecordId,
} from '@daoyuan/content/wiki-dataset/identity';
import {
  WIKI_CHARACTER_FACET_FIELDS,
  type WikiCharacterFacets,
} from '@daoyuan/content/wiki-dataset/character-facets';
import {
  catalogChangelogCodec,
  datasetCharacterCodec,
  datasetFortuneIndexCodec,
  datasetGalleryCodec,
  datasetIndexCodec,
  datasetLoreFileCodec,
  datasetLoreIndexCodec,
  projectDatasetGalleryCharacter,
  type DatasetGalleryCharacter,
} from '@daoyuan/data/artifacts';
import { catalogDataPackageRoot, catalogSeriesPath, generatedCatalogPath } from '@daoyuan/data/paths';
import {
  decodeCatalogSearchArtifactResource,
  decodeCatalogSearchManifestResource,
} from '@daoyuan/data/search';
import { catalogSearchRevisions } from '@daoyuan/data/search-metadata';
import { canonicalJsonIdentity, sha256Utf8 as sha256 } from '@daoyuan/schema/canonical-json-identity';
import { compareUtf16CodeUnits as compareText } from '@daoyuan/schema/text';
import { CATALOG_SEARCH_ARTIFACT_KINDS } from '@daoyuan/search/resource';

import { catalogVersionSourceInputs, getSourceCommitForSourceFiles } from '@daoyuan/data/catalog-sources';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { canonicalizeJson, canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import {
  readValidatedTermSummary,
  termSummaryFileCodec,
  type TermSummaryFile,
} from '../term-summaries/contracts';

/**
 * Builtin Wiki Datasets, produced from the committed generated catalog and
 * each series' committed term summaries. The same checkout yields the same bytes: every resource is either an existing
 * artifact's committed bytes or canonical JSON derived from them, and the
 * only provenance is each version's source commit, which changes only when
 * that version's own inputs do.
 */

/** One immutable KV resource: its content-derived key and its exact stored bytes. */
export type ProducedWikiResource = Readonly<{ key: string; value: string }>;

export type ProducedBuiltinWikiDataset = Readonly<{
  datasetId: string;
  version: ConcreteVersionKey;
  manifestRevision: string;
  entryCount: number;
  /** The manifest and every key it reaches, each once. */
  resources: readonly ProducedWikiResource[];
}>;

export type BuiltinWikiDatasetOptions = Readonly<{
  versions?: readonly ConcreteVersionKey[];
  /** The Git revision of one version's source inputs; defaults to their last content commit. */
  sourceRevision?: (version: ConcreteVersionKey) => string;
}>;

const CHANGELOG_PATH = generatedCatalogPath(catalogDataPackageRoot, 'changelog.json');

const utf8 = new TextDecoder('utf-8', { fatal: true });

function uniqueText(values: readonly string[], exclude?: string): string[] {
  return [...new Set(values.map((value) => value.trim()))]
    .filter((value) => value.length > 0 && value !== exclude);
}

function decodeJson<Data>(
  codec: Readonly<{ safeDecode(value: unknown): { success: true; data: { data: Data } } | { success: false; error: unknown } }>,
  text: string,
  label: string,
): Data {
  const decoded = codec.safeDecode(JSON.parse(text) as unknown);
  if (!decoded.success) throw new Error(`Invalid generated ${label}`, { cause: decoded.error });
  return decoded.data.data;
}

function assertSourceVersion(actual: string, version: ConcreteVersionKey, label: string): void {
  if (actual !== version) throw new Error(`Generated ${label} belongs to ${actual}, not ${version}`);
}

type Producer = Readonly<{
  add(key: string, value: string): void;
  resources(): ProducedWikiResource[];
}>;

/** Collects resources once per key; a second, different value under one key is a hash collision. */
function createProducer(): Producer {
  const values = new Map<string, string>();
  return {
    add(key, value) {
      const existing = values.get(key);
      if (existing !== undefined && existing !== value) throw new Error(`Conflicting bytes for ${key}`);
      values.set(key, value);
    },
    resources: () => [...values].map(([key, value]) => ({ key, value })),
  };
}

function addDocument(
  producer: Producer,
  document: WikiEntryDocument,
  source: WikiEntryOwnSource,
): WikiDatasetEntrySummary {
  const { canonicalJson, sha256: revision } = canonicalJsonIdentity(wikiEntryDocumentCodec.encode(document));
  producer.add(wikiDatasetKeys.entry(revision), canonicalJson);
  return {
    id: document.id,
    kind: document.kind,
    title: document.title,
    aliases: document.aliases,
    ...(document.kind === 'lore' ? { category: document.category } : {}),
    document: revision,
    source,
  };
}

/** The generated record's facets as it spells them, without empty ones. */
function characterFacets(character: CharacterRecord): WikiCharacterFacets {
  return Object.fromEntries(WIKI_CHARACTER_FACET_FIELDS
    .map((field) => [field, character[field].trim()] as const)
    .filter(([, value]) => value.length > 0));
}

function characterDocument(
  character: CharacterRecord,
  source: WikiEntryOwnSource,
  summaries: TermSummaryFile,
): WikiEntryDocument {
  const title = character.name.trim();
  return {
    id: builtinWikiEntryId(character.id),
    kind: 'character',
    title,
    aliases: uniqueText(character.aliases, title),
    keywords: [],
    summary: readValidatedTermSummary(summaries, characterTermRecordId(title), 'character', title) ?? '',
    body: character.rawText,
    images: character.images,
    sources: [source],
    facets: characterFacets(character),
    builtin: character,
  };
}

function loreDocument(entry: LoreRecord, source: WikiEntryOwnSource, summaries: TermSummaryFile): WikiEntryDocument {
  const title = entry.title.trim();
  return {
    id: builtinWikiEntryId(entry.id),
    kind: 'lore',
    title,
    aliases: [],
    keywords: uniqueText(entry.keys),
    summary: readValidatedTermSummary(summaries, loreTermRecordId(entry), 'lore', title) ?? '',
    body: entry.rawText,
    images: entry.images,
    sources: [source],
    category: entry.category,
    builtin: entry,
  };
}

/** The search manifest bytes and the scope artifacts it binds; versions without search have none. */
const readSearch = Effect.fn('data.read-search')(function* (
  version: ConcreteVersionKey,
  producer: Producer,
): Effect.fn.Return<Readonly<{ manifest: string | null; search: WikiDatasetSearchReference[] }>, unknown> {
  const path = (name: string) => generatedCatalogPath(catalogDataPackageRoot, version, 'search', name);
  if (!existsSync(path('manifest.json'))) return { manifest: null, search: [] };
  const readBytes = (name: string) => portStep(() => readFile(path(name))).pipe(
    Effect.map((bytes) => new Uint8Array(bytes)),
  );
  const manifestBytes = yield* readBytes('manifest.json');
  const { manifest } = yield* decodeCatalogSearchManifestResource(
    version,
    catalogSearchRevisions[version],
    manifestBytes,
  );
  const search: WikiDatasetSearchReference[] = [];
  for (const scope of CATALOG_SEARCH_SCOPES) {
    for (const artifact of CATALOG_SEARCH_ARTIFACT_KINDS) {
      const kind = WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT[artifact];
      // The decoder verifies the bytes against the hash the manifest records.
      const resource = yield* decodeCatalogSearchArtifactResource(
        version, scope, artifact, yield* readBytes(`${scope}.${artifact}.json`), manifest,
      );
      const revision = resource.sha256.slice('sha256:'.length);
      producer.add(wikiDatasetKeys.search(revision, scope), utf8.decode(resource.bytes));
      search.push({ scope, kind, resource: revision });
    }
  }
  return { manifest: utf8.decode(manifestBytes), search };
});

const produceDataset = Effect.fn('data.produce-dataset')(function* (
  version: ConcreteVersionKey,
  gitRevision: string,
  changelog: string,
): Effect.fn.Return<ProducedBuiltinWikiDataset, unknown> {
  const read = (...segments: string[]) => readFile(
    generatedCatalogPath(catalogDataPackageRoot, version, ...segments),
    'utf8',
  );
  const producer = createProducer();
  const source: WikiEntryOwnSource = { kind: 'builtin', version, gitRevision };

  const indexBytes = yield* awaitPort(read('index.json'));
  const index = decodeJson(datasetIndexCodec, indexBytes, `${version} dataset index`);
  assertSourceVersion(index.sourceVersion, version, 'dataset index');
  const loreIndexBytes = yield* awaitPort(read('lore', 'index.json'));
  const loreIndex = decodeJson(datasetLoreIndexCodec, loreIndexBytes, `${version} Lore index`);
  assertSourceVersion(loreIndex.sourceVersion, version, 'Lore index');
  const fortuneIndexBytes = yield* awaitPort(read('fortunes', 'index.json'));
  assertSourceVersion(
    decodeJson(datasetFortuneIndexCodec, fortuneIndexBytes, `${version} Fortune index`).sourceVersion,
    version,
    'Fortune index',
  );
  const termSummaryBytes = yield* awaitPort(readFile(catalogSeriesPath(version, 'term-summaries.json'), 'utf8'));
  const summaries = decodeJson(termSummaryFileCodec, termSummaryBytes, `${version} term summaries`);
  assertSourceVersion(summaries.version, version, 'term summaries');

  const entries: WikiDatasetEntrySummary[] = [];
  const characters: DatasetGalleryCharacter[] = [];
  for (const { id } of index.characters) {
    const file = decodeJson(datasetCharacterCodec, (yield* awaitPort(read('characters', `${id}.json`))), `${version} character ${id}`);
    assertSourceVersion(file.sourceVersion, version, `character ${id}`);
    if (file.character.id !== id) return yield* Effect.fail(new Error(`Generated ${version} character ${id} names ${file.character.id}`));
    entries.push(addDocument(producer, characterDocument(file.character, source, summaries), source));
    characters.push(projectDatasetGalleryCharacter(file.character));
  }
  for (const { id } of loreIndex.entries) {
    const file = decodeJson(datasetLoreFileCodec, (yield* awaitPort(read('lore', `${id}.json`))), `${version} Lore entry ${id}`);
    assertSourceVersion(file.sourceVersion, version, `Lore entry ${id}`);
    if (file.entry.id !== id) return yield* Effect.fail(new Error(`Generated ${version} Lore entry ${id} names ${file.entry.id}`));
    entries.push(addDocument(producer, loreDocument(file.entry, source, summaries), source));
  }
  // Every ID above is a builtin one, so each has its record number.
  entries.sort((left, right) => builtinWikiEntryNumber(left.id)! - builtinWikiEntryNumber(right.id)!);

  const { manifest: searchManifest, search } = yield* readSearch(version, producer);
  const named: [string, string | null][] = [
    [WIKI_DATASET_RESOURCES.changelog, changelog],
    [WIKI_DATASET_RESOURCES.datasetIndex, indexBytes],
    [WIKI_DATASET_RESOURCES.fortuneIndex, fortuneIndexBytes],
    [WIKI_DATASET_RESOURCES.gallery, canonicalizeJson(datasetGalleryCodec.encode({ sourceVersion: version, characters }))],
    [WIKI_DATASET_RESOURCES.loreIndex, loreIndexBytes],
    [WIKI_DATASET_RESOURCES.searchManifest, searchManifest],
    [WIKI_DATASET_RESOURCES.termSummaries, termSummaryBytes],
  ];
  const resources: WikiDatasetResourceReference[] = named.flatMap(([name, value]) => {
    if (value === null) return [];
    const revision = sha256(value);
    producer.add(wikiDatasetKeys.resource(revision), value);
    return [{ name, resource: revision }];
  });

  const manifest: WikiDatasetManifest = {
    datasetId: builtinWikiDatasetId(version),
    presentation: { kind: 'builtin', version },
    entries,
    resources: resources.sort((left, right) => compareText(left.name, right.name)),
    search: search.sort((left, right) => compareText(left.scope, right.scope) || compareText(left.kind, right.kind)),
  };
  const { canonicalJson, sha256: manifestRevision } = canonicalJsonIdentity(wikiDatasetManifestCodec.encode(manifest));
  producer.add(wikiDatasetKeys.dataset(manifestRevision), canonicalJson);
  return {
    datasetId: manifest.datasetId,
    version,
    manifestRevision,
    entryCount: entries.length,
    resources: producer.resources().sort((left, right) => compareText(left.key, right.key)),
  };
});

/**
 * One builtin Dataset per registered catalog version (or the selected
 * versions), with every immutable resource its manifest reaches. The
 * cross-version changelog is the same resource in every manifest.
 */
export function produceBuiltinWikiDatasets(
  options: BuiltinWikiDatasetOptions = {},
): Promise<readonly ProducedBuiltinWikiDataset[]> {
  return runPromise(Effect.gen(function* () {
    const versions = options.versions ?? REGISTERED_VERSION_KEYS;
    const sourceRevision = options.sourceRevision
      ?? ((version: ConcreteVersionKey) => getSourceCommitForSourceFiles(catalogVersionSourceInputs(version)));
    const changelog = yield* awaitPort(readFile(CHANGELOG_PATH, 'utf8'));
    decodeJson(catalogChangelogCodec, changelog, 'Catalog changelog');
    const datasets: ProducedBuiltinWikiDataset[] = [];
    for (const version of versions) {
      datasets.push((yield* produceDataset(version, sourceRevision(version), changelog)));
    }
    return datasets;
  }));
}

/** A published builtin Dataset: its manifest revision and the stored text of the keys it reaches. */
export type PublishedBuiltinWikiDataset = Readonly<{
  manifestRevision: string;
  /** A published key's stored text; null when it holds none. */
  read(key: string): Promise<string | null>;
}>;

/**
 * A resource's bytes as readers compare them: canonical JSON without the
 * `data.generatedAt` that generated artifacts copy from the commit time of
 * their source inputs. Null for bytes that are not JSON.
 */
function withoutGenerationTime(text: string): string | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const { data, ...envelope } = value as Record<string, unknown>;
    if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
      const { generatedAt: _generatedAt, ...rest } = data as Record<string, unknown>;
      return canonicalizeJson({ ...envelope, data: rest });
    }
  }
  return canonicalizeJson(value);
}

/** The one source commit every entry of a builtin manifest names; null when they name none or several. */
function publishedSourceRevision(manifest: WikiDatasetManifest): string | null {
  const revisions = new Set(manifest.entries.map(({ source }) => (source.kind === 'builtin' ? source.gitRevision : null)));
  const [revision] = revisions;
  return revisions.size === 1 && revision !== null && revision !== undefined ? revision : null;
}

/**
 * Whether a published builtin manifest already publishes what this checkout
 * produces for its version, apart from provenance. Provenance is the source
 * commit each entry names and the generation times the index resources copy
 * from it. Both follow the Git history of the source inputs, so rewriting or
 * re-merging that history changes them, and every manifest with them, while
 * nothing the Wiki renders changes. The check produces the version again under
 * the published source commit: the result must be the published manifest,
 * except for named resources whose bytes differ only in `data.generatedAt`.
 * It is false whenever that cannot be shown: a key that is missing or
 * unreadable, entries that disagree on their commit, or a version this
 * checkout does not produce.
 */
export function publishesSameBuiltinContent(published: PublishedBuiltinWikiDataset): Promise<boolean> {
  return runPromise(Effect.gen(function* () {
    const manifestText = yield* awaitPort(published.read(wikiDatasetKeys.dataset(published.manifestRevision)));
    const decoded = manifestText === null ? null : wikiDatasetManifestCodec.safeDecodeJson(manifestText);
    if (decoded === null || !decoded.success) return false;
    const manifest = decoded.data.data;
    const gitRevision = publishedSourceRevision(manifest);
    const presented = manifest.presentation.kind === 'builtin' ? manifest.presentation.version : null;
    const version = REGISTERED_VERSION_KEYS.find((candidate) => candidate === presented);
    if (gitRevision === null || version === undefined) return false;

    const changelog = yield* awaitPort(readFile(CHANGELOG_PATH, 'utf8'));
    const replay = yield* produceDataset(version, gitRevision, changelog);
    if (replay.manifestRevision === published.manifestRevision) return true;
    const replayed = new Map(replay.resources.map(({ key, value }) => [key, value]));
    const replayManifest = wikiDatasetManifestCodec.decodeJson(replayed.get(wikiDatasetKeys.dataset(replay.manifestRevision))!).data;
    const { resources: replayResources, ...replayRest } = replayManifest;
    const { resources: publishedResources, ...publishedRest } = manifest;
    if (!canonicalJsonEquals(replayRest, publishedRest)) return false;
    if (!canonicalJsonEquals(replayResources.map(({ name }) => name), publishedResources.map(({ name }) => name))) return false;

    for (const [index, { resource }] of publishedResources.entries()) {
      const replayRevision = replayResources[index]!.resource;
      if (replayRevision === resource) continue;
      const publishedText = yield* awaitPort(published.read(wikiDatasetKeys.resource(resource)));
      if (publishedText === null) return false;
      const ownBytes = withoutGenerationTime(publishedText);
      if (ownBytes === null || ownBytes !== withoutGenerationTime(replayed.get(wikiDatasetKeys.resource(replayRevision))!)) {
        return false;
      }
    }
    return true;
  }));
}
