import registryJson from '../../data/applause-character-registry.json';

export type ApplauseCharacterStatus = 'active' | 'retired';

export type ApplauseCharacterIdentity = {
  characterId: number;
  name: string;
  status: ApplauseCharacterStatus;
};

type ApplauseCharacterRegistryFile = {
  schemaVersion: 1;
  characters: ApplauseCharacterIdentity[];
};

function loadRegistry(value: unknown): ApplauseCharacterRegistryFile {
  if (!value || typeof value !== 'object') throw new Error('Invalid applause character registry');
  const candidate = value as Partial<ApplauseCharacterRegistryFile>;
  if (candidate.schemaVersion !== 1 || !Array.isArray(candidate.characters)) {
    throw new Error('Invalid applause character registry');
  }

  const ids = new Set<number>();
  const names = new Set<string>();
  let previousId = -1;
  const characters = candidate.characters.map((entry) => {
    if (
      !entry
      || typeof entry !== 'object'
      || !Number.isSafeInteger(entry.characterId)
      || entry.characterId <= 0
      || typeof entry.name !== 'string'
      || (entry.status !== 'active' && entry.status !== 'retired')
      || entry.characterId <= previousId
      || ids.has(entry.characterId)
      || names.has(entry.name)
    ) {
      throw new Error('Invalid applause character registry entry');
    }
    previousId = entry.characterId;
    ids.add(entry.characterId);
    names.add(entry.name);
    return Object.freeze({
      characterId: entry.characterId,
      name: entry.name,
      status: entry.status,
    });
  });

  return {
    schemaVersion: 1,
    characters,
  };
}

const registry = loadRegistry(registryJson);

export const APPLAUSE_CHARACTERS = Object.freeze(registry.characters);
export const ACTIVE_APPLAUSE_CHARACTERS = Object.freeze(
  APPLAUSE_CHARACTERS.filter((character) => character.status === 'active'),
);

const charactersById = new Map(APPLAUSE_CHARACTERS.map((character) => [character.characterId, character]));
const charactersByName = new Map(APPLAUSE_CHARACTERS.map((character) => [character.name, character]));

export function getApplauseCharacterById(characterId: number): ApplauseCharacterIdentity | undefined {
  return charactersById.get(characterId);
}

export function getApplauseCharacterByName(name: string): ApplauseCharacterIdentity | undefined {
  return charactersByName.get(name);
}

export function getActiveApplauseCharacterById(characterId: number): ApplauseCharacterIdentity | undefined {
  const character = getApplauseCharacterById(characterId);
  return character?.status === 'active' ? character : undefined;
}

export function getActiveApplauseCharacterByName(name: string): ApplauseCharacterIdentity | undefined {
  const character = getApplauseCharacterByName(name);
  return character?.status === 'active' ? character : undefined;
}

