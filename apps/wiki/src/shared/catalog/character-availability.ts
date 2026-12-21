import type { VersionKey } from '@daoyuan/content/versioning';
import type { DatasetIndex } from '@daoyuan/data/artifacts';
import { findIndexedCharacter } from '@daoyuan/data/server/catalog';

/**
 * Join the published indexes, oldest first, by permanent character ID. A route
 * that already found a character pins its ID. A missing route prefers a
 * canonical name over an alias, then the earliest match.
 */
export function resolveCharacterAvailability(
  indexes: ReadonlyMap<VersionKey, DatasetIndex>,
  name: string,
  characterId?: number,
) {
  const matches = Array.from(indexes).flatMap(([version, index]) => {
    const entry = findIndexedCharacter(index, name);
    return entry && (characterId === undefined || entry.id === characterId) ? [{ version, entry, index }] : [];
  });
  const canonical = (matches.find(({ entry }) => entry.name === name) ?? matches[0])?.entry;
  if (!canonical) return null;
  const same = matches.filter(({ entry }) => entry.id === canonical.id);
  const latest = same.at(-1)!;
  const names = new Set(latest.index.characters.map((entry) => entry.name));
  return {
    canonicalName: canonical.name,
    matchedBy: canonical.name === name ? 'name' as const : 'alias' as const,
    versions: same.map(({ version }) => version),
    aliases: [...new Set(latest.entry.aliases.filter((alias) => !names.has(alias)))].sort(),
  };
}

export type CharacterVersionAvailability = NonNullable<ReturnType<typeof resolveCharacterAvailability>>;

export function missingCharacterInVersion(version: VersionKey, availability: CharacterVersionAvailability) {
  const { versions, aliases, ...character } = availability;
  return { kind: 'missing-in-version' as const, version, ...character, versionsWithCharacter: versions, aliases };
}
