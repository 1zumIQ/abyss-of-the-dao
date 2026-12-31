import { findCharacterByNameOrAlias } from '@daoyuan/content/character/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { DatasetIndex } from '@daoyuan/data/artifacts';
import type { CatalogSource } from '@daoyuan/data/server/catalog';
import { portStep } from '@daoyuan/effect-kit/ports';
import * as Effect from 'effect/Effect';

/** The dataset index of every version a catalog publishes, oldest first. */
export type PublishedDatasetIndexes = ReadonlyMap<VersionKey, DatasetIndex>;

/** Reads the given versions' indexes together; a version left out has none, so availability never names it. */
export const loadPublishedDatasetIndexes = Effect.fn('wiki.catalog.published-dataset-indexes')(function* (
  source: Pick<CatalogSource, 'loadDatasetIndex'>,
  versions: readonly VersionKey[],
): Effect.fn.Return<PublishedDatasetIndexes, unknown> {
  return new Map(yield* Effect.forEach(versions, (version) => Effect.map(
    portStep(() => source.loadDatasetIndex(version)),
    (index) => [version, index] as const,
  ), { concurrency: 'unbounded' }));
});

/**
 * Join the published indexes, oldest first, by permanent character ID. A route
 * that already found a character pins its ID. A missing route prefers a
 * canonical name over an alias, then the earliest match.
 */
export function resolveCharacterAvailability(
  indexes: PublishedDatasetIndexes,
  name: string,
  characterId?: number,
) {
  const matches = Array.from(indexes).flatMap(([version, index]) => {
    const entry = findCharacterByNameOrAlias(index.characters, name);
    return entry && (characterId === undefined || entry.id === characterId) ? [{ version, entry, index }] : [];
  });
  const canonical = (matches.find(({ entry }) => entry.name === name) ?? matches[0])?.entry;
  if (!canonical) return null;
  const same = matches.filter(({ entry }) => entry.id === canonical.id);
  const latest = same.at(-1)!;
  const names = new Set(latest.index.characters.map((entry) => entry.name));
  return {
    canonicalName: canonical.name,
    versions: same.map(({ version }) => version),
    aliases: [...new Set(latest.entry.aliases.filter((alias) => !names.has(alias)))].sort(),
  };
}

export type CharacterVersionAvailability = NonNullable<ReturnType<typeof resolveCharacterAvailability>>;

export function missingCharacterInVersion(version: VersionKey, availability: CharacterVersionAvailability) {
  const { versions, aliases, ...character } = availability;
  return { kind: 'missing-in-version' as const, version, ...character, versionsWithCharacter: versions, aliases };
}
