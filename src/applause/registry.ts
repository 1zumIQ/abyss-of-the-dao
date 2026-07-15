import sourceRegistryJson from '../../data/applause-character-registry.json';
import publicRegistryJson from '../../public/applause-character-registry.json';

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

type PublicApplauseCharacterRegistryFile = {
  schemaVersion: 1;
  characters: Record<string, number>;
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

  return { schemaVersion: 1, characters };
}

function loadPublicRegistry(value: unknown): PublicApplauseCharacterRegistryFile {
  if (!value || typeof value !== 'object') throw new Error('Invalid public applause character registry');
  const candidate = value as Partial<PublicApplauseCharacterRegistryFile>;
  if (
    candidate.schemaVersion !== 1
    || !candidate.characters
    || typeof candidate.characters !== 'object'
    || Array.isArray(candidate.characters)
  ) {
    throw new Error('Invalid public applause character registry');
  }
  return { schemaVersion: 1, characters: candidate.characters };
}

export function projectPublishedActiveApplauseCharacters(
  characters: readonly ApplauseCharacterIdentity[],
  publishedCharacters: Readonly<Record<string, number>>,
): readonly ApplauseCharacterIdentity[] {
  const byId = new Map(characters.map((character) => [character.characterId, character]));
  const publishedIds = new Set<number>();

  for (const [name, characterId] of Object.entries(publishedCharacters)) {
    if (!name || !Number.isSafeInteger(characterId) || characterId <= 0 || publishedIds.has(characterId)) {
      throw new Error('Invalid public applause character registry entry');
    }
    const character = byId.get(characterId);
    if (!character || character.name !== name || character.status !== 'active') {
      throw new Error('Public applause character registry is not an active source projection');
    }
    publishedIds.add(characterId);
  }

  return Object.freeze(characters.filter((character) => (
    character.status === 'active' && publishedIds.has(character.characterId)
  )));
}

const registry = loadRegistry(sourceRegistryJson);
const publicRegistry = loadPublicRegistry(publicRegistryJson);

export const APPLAUSE_CHARACTERS = Object.freeze(registry.characters);
export const ACTIVE_APPLAUSE_CHARACTERS = projectPublishedActiveApplauseCharacters(
  APPLAUSE_CHARACTERS,
  publicRegistry.characters,
);

const charactersById = new Map(APPLAUSE_CHARACTERS.map((character) => [character.characterId, character]));
const publishedActiveIds = new Set(ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId));

export function getApplauseCharacterById(characterId: number): ApplauseCharacterIdentity | undefined {
  return charactersById.get(characterId);
}

export function getActiveApplauseCharacterById(characterId: number): ApplauseCharacterIdentity | undefined {
  const character = getApplauseCharacterById(characterId);
  return character?.status === 'active' && publishedActiveIds.has(characterId)
    ? character
    : undefined;
}
