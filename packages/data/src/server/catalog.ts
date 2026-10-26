import 'server-only';

import {
  CHARACTER_DATA_SCHEMA_VERSION,
  type CharacterData,
  type CharacterRecord,
} from '@daoyuan/content/character/domain';
import { LORE_CATEGORIES, type LoreIndexData } from '@daoyuan/content/lore/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import { loadDatasetCharacter, loadDatasetIndex, loadLoreIndex } from '@daoyuan/data/server';

/** Read the generated records without applying a delivery's image origin or routes. */
export async function loadCharacterDataset(version: VersionKey): Promise<CharacterData> {
  const index = await loadDatasetIndex(version);
  const characters = await Promise.all(index.characters.map(async (entry) => (
    (await loadDatasetCharacter(version, entry.id)).character
  )));
  return {
    schemaVersion: CHARACTER_DATA_SCHEMA_VERSION,
    sourceVersion: version,
    generatedAt: index.generatedAt,
    stats: index.stats,
    characters,
  };
}

/** Names and aliases use the generated index's canonical identity. */
export async function findCharacterByName(
  version: VersionKey,
  rawName: string,
): Promise<CharacterRecord | null> {
  const name = rawName.trim();
  if (!name) return null;
  const index = await loadDatasetIndex(version);
  const entry = index.characters.find((character) => (
    character.name === name || character.aliases.includes(name)
  ));
  return entry ? (await loadDatasetCharacter(version, entry.id)).character : null;
}

/** The content category order is shared by browsing and public knowledge results. */
export async function loadLoreCatalogIndex(version: VersionKey): Promise<LoreIndexData> {
  const index = await loadLoreIndex(version);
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
