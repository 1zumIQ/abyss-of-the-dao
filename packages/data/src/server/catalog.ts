import 'server-only';

import {
  CHARACTER_DATA_SCHEMA_VERSION,
  type CharacterData,
} from '@daoyuan/content/character/domain';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { LORE_CATEGORIES, loreIndexEntry, type LoreIndexData, type LoreRecord } from '@daoyuan/content/lore/domain';
import type { ConcreteVersionKey, VersionKey } from '@daoyuan/content/versioning';
import type {
  CatalogChangelogArtifactEntry,
  DatasetCharacterFile,
  DatasetFortuneIndex,
  DatasetIndex,
  DatasetLoreFile,
  DatasetLoreIndex,
} from '@daoyuan/data/artifacts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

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
export function loadCharacterDataset(source: CatalogSource, version: VersionKey): Promise<CharacterData> {
  return runPromise(Effect.gen(function* () {
    const index = yield* portStep(() => source.loadDatasetIndex(version));
    const characters = yield* Effect.forEach(index.characters, (entry) => (
      portStep(() => source.loadDatasetCharacter(version, entry.id)).pipe(Effect.map((file) => file.character))
    ), { concurrency: 'unbounded' });
    return {
      schemaVersion: CHARACTER_DATA_SCHEMA_VERSION,
      sourceVersion: version,
      generatedAt: index.generatedAt,
      stats: index.stats,
      characters,
    };
  }));
}

/** An alias never takes a character's canonical name, even if it occurs earlier in the index. */
export function findIndexedCharacter(index: DatasetIndex, name: string) {
  return index.characters.find((entry) => entry.name === name)
    ?? index.characters.find((entry) => entry.aliases.includes(name));
}

/** Names and aliases use the index's canonical identity. */
export function findCharacterByName(
  source: CatalogSource,
  version: VersionKey,
  rawName: string,
): Promise<CharacterRecord | null> {
  return runPromise(Effect.gen(function* () {
    const name = rawName.trim();
    if (!name) return null;
    const index = yield* portStep(() => source.loadDatasetIndex(version));
    const entry = findIndexedCharacter(index, name);
    return entry ? (yield* portStep(() => source.loadDatasetCharacter(version, entry.id))).character : null;
  }));
}

/** The content category order is shared by browsing and public knowledge results. */
export function loadLoreCatalogIndex(source: CatalogSource, version: VersionKey): Promise<LoreIndexData> {
  return runPromise(Effect.gen(function* () {
    const index = yield* portStep(() => source.loadLoreIndex(version));
    const entries = index.entries.map(loreIndexEntry);
    const groups = LORE_CATEGORIES.map((category) => {
      const categoryEntries = entries.filter((entry) => entry.category === category);
      return { category, count: categoryEntries.length, entries: categoryEntries };
    }).filter((group) => group.count > 0);
    return { version, generatedAt: index.generatedAt, groups, entries };
  }));
}

export function loadCharacterTermSummary(
  source: CatalogSource,
  version: ConcreteVersionKey,
  character: CharacterRecord,
): Promise<string> {
  return runPromise(Effect.gen(function* () {
    const name = character.name.trim();
    if (!name) return yield* Effect.fail(new TypeError('Character name is required'));

    const summary = readValidatedTermSummary(
      (yield* portStep(() => source.loadTermSummaryFile(version))),
      `character:${name}`,
      'character',
      name,
    );
    if (!summary) {
      return yield* Effect.fail(new Error(`Missing validated character summary for ${version} ${name}`));
    }
    return summary;
  }));
}

export function findLoreTermSummary(
  source: CatalogSource,
  version: ConcreteVersionKey,
  entry: LoreRecord,
): Promise<string | null> {
  return runPromise(Effect.gen(function* () {
    const normalizedTitle = entry.title.trim();
    if (!normalizedTitle) return yield* Effect.fail(new TypeError('Lore title is required'));
    if (!Number.isSafeInteger(entry.id) || entry.id < 0) return yield* Effect.fail(new TypeError('Lore id is invalid'));

    return readValidatedTermSummary(
      (yield* portStep(() => source.loadTermSummaryFile(version))),
      `lore:${entry.category}:${entry.id}`,
      'lore',
      normalizedTitle,
    );
  }));
}
