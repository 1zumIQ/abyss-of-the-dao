import type { CharacterData, CharacterRecord } from './character';

export function findCharacterByName(data: CharacterData | null | undefined, name: string | null | undefined): CharacterRecord | null {
  const normalizedName = typeof name === 'string' ? name.trim() : '';
  if (!data || !normalizedName) return null;

  return data.characters.find((character) => (
    character.name === normalizedName ||
    character.aliases.includes(normalizedName)
  )) ?? null;
}
