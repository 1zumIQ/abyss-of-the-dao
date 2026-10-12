import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import sourceRegistryJson from './character-registry.json' with { type: 'json' };

export type ApplauseCharacterStatus = 'active' | 'retired';

export type ApplauseCharacterIdentity = {
  characterId: number;
  name: string;
  status: ApplauseCharacterStatus;
};

export const APPLAUSE_CHARACTER_REGISTRY_SCHEMA_VERSION = 2 as const;
const characterIdentitySchema = z.object({
  characterId: z.number().int().safe().positive(),
  name: z.string().min(1),
  status: z.enum(['active', 'retired']),
});
const registryDataSchema = z.object({
  characters: z.array(characterIdentitySchema),
}).superRefine(({ characters }, context) => {
  const ids = new Set<number>();
  const names = new Set<string>();
  let previousId = -1;
  for (const [index, entry] of characters.entries()) {
    if (
      entry.characterId <= previousId
      || ids.has(entry.characterId)
      || names.has(entry.name)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['characters', index],
        message: 'Registry identities must be sorted and unique',
      });
    }
    previousId = entry.characterId;
    ids.add(entry.characterId);
    names.add(entry.name);
  }
});
const legacyRegistrySchema = z.object({
  schemaVersion: z.literal(1),
  characters: z.array(characterIdentitySchema),
});

export const applauseCharacterRegistryCodec = createVersionedEnvelopeCodec({
  schemaVersion: APPLAUSE_CHARACTER_REGISTRY_SCHEMA_VERSION,
  dataSchema: registryDataSchema,
  persistedSchema: z.union([
    legacyRegistrySchema,
    createEnvelopeSchema(APPLAUSE_CHARACTER_REGISTRY_SCHEMA_VERSION, registryDataSchema),
  ]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? { characters: persisted.characters }
    : persisted.data,
});

function loadRegistry(value: unknown): { characters: readonly ApplauseCharacterIdentity[] } {
  const decoded = applauseCharacterRegistryCodec.decode(value);
  return {
    characters: decoded.data.characters.map((entry) => Object.freeze(entry)),
  };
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

export const APPLAUSE_CHARACTERS = Object.freeze(registry.characters);
export const ACTIVE_APPLAUSE_CHARACTERS = Object.freeze(
  APPLAUSE_CHARACTERS.filter((character) => character.status === 'active'),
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
