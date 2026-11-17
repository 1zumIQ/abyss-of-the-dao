import 'server-only';

import {
  CHARACTER_DATA_SCHEMA_VERSION,
  type CharacterData,
} from '@daoyuan/content/character/domain';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { LORE_CATEGORIES, type LoreIndexData, type LoreRecord } from '@daoyuan/content/lore/domain';
import type { ConcreteVersionKey, VersionKey } from '@daoyuan/content/versioning';
import type {
  CatalogChangelogArtifactEntry,
  DatasetCharacterFile,
  DatasetFortuneIndex,
  DatasetIndex,
  DatasetLoreFile,
  DatasetLoreIndex,
} from '@daoyuan/data/artifacts';

import { readValidatedTermSummary, type TermSummaryFile } from '../term-summaries/contracts';

/**
 * The low-level catalog reads the Wiki renders from. The generated catalog
 * compiled into a deployment and the published Wiki Datasets both implement
 * it; callers choose a source explicitly and pass it to the derived reads
 * below. Every read decodes its bytes and checks their identity, and an
 * implementation never substitutes one source for another.
 */
export type CatalogSource = Readonly<{
  /** The cross-version changelog, newest version first. */
  loadCatalogChangelog(): Promise<readonly CatalogChangelogArtifactEntry[]>;
  loadDatasetIndex(version: ConcreteVersionKey): Promise<DatasetIndex>;
  loadDatasetCharacter(version: ConcreteVersionKey, id: number): Promise<DatasetCharacterFile>;
  loadLoreIndex(version: ConcreteVersionKey): Promise<DatasetLoreIndex>;
  loadLoreEntry(version: ConcreteVersionKey, id: number): Promise<DatasetLoreFile>;
  loadFortuneIndex(version: ConcreteVersionKey): Promise<DatasetFortuneIndex>;
  loadTermSummaryFile(version: ConcreteVersionKey): Promise<TermSummaryFile>;
}>;

/** Read the records without applying a delivery's image origin or routes. */
export async function loadCharacterDataset(source: CatalogSource, version: VersionKey): Promise<CharacterData> {
  const index = await source.loadDatasetIndex(version);
  const characters = await Promise.all(index.characters.map(async (entry) => (
    (await source.loadDatasetCharacter(version, entry.id)).character
  )));
  return {
    schemaVersion: CHARACTER_DATA_SCHEMA_VERSION,
    sourceVersion: version,
    generatedAt: index.generatedAt,
    stats: index.stats,
    characters,
  };
}

/** Names and aliases use the index's canonical identity. */
export async function findCharacterByName(
  source: CatalogSource,
  version: VersionKey,
  rawName: string,
): Promise<CharacterRecord | null> {
  const name = rawName.trim();
  if (!name) return null;
  const index = await source.loadDatasetIndex(version);
  const entry = index.characters.find((character) => (
    character.name === name || character.aliases.includes(name)
  ));
  return entry ? (await source.loadDatasetCharacter(version, entry.id)).character : null;
}

/** The content category order is shared by browsing and public knowledge results. */
export async function loadLoreCatalogIndex(source: CatalogSource, version: VersionKey): Promise<LoreIndexData> {
  const index = await source.loadLoreIndex(version);
  const entries = index.entries.map((entry) => ({
    id: entry.id,
    category: entry.category,
    title: entry.title,
    keys: [...entry.keys],
  }));
  const groups = LORE_CATEGORIES.map((category) => {
    const categoryEntries = entries.filter((entry) => entry.category === category);
    return { category, count: categoryEntries.length, entries: categoryEntries };
  }).filter((group) => group.count > 0);
  return { version, generatedAt: index.generatedAt, groups, entries };
}

export async function loadCharacterTermSummary(
  source: CatalogSource,
  version: ConcreteVersionKey,
  character: CharacterRecord,
): Promise<string> {
  const name = character.name.trim();
  if (!name) throw new TypeError('Character name is required');

  const summary = readValidatedTermSummary(
    await source.loadTermSummaryFile(version),
    `character:${name}`,
    'character',
    name,
  );
  if (!summary) {
    throw new Error(`Missing validated character summary for ${version} ${name}`);
  }
  return summary;
}

export async function findLoreTermSummary(
  source: CatalogSource,
  version: ConcreteVersionKey,
  entry: LoreRecord,
): Promise<string | null> {
  const normalizedTitle = entry.title.trim();
  if (!normalizedTitle) throw new TypeError('Lore title is required');
  if (!Number.isSafeInteger(entry.id) || entry.id < 0) throw new TypeError('Lore id is invalid');

  return readValidatedTermSummary(
    await source.loadTermSummaryFile(version),
    `lore:${entry.category}:${entry.id}`,
    'lore',
    normalizedTitle,
  );
}
