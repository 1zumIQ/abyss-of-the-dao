import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import type { ApplauseCharacterIdentity } from '@daoyuan/content/character/registry';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import * as z from 'zod';

const PUBLIC_APPLAUSE_CHARACTER_REGISTRY_SCHEMA_VERSION = 2 as const;

const publicRegistryDataSchema = z.object({
  characters: z.record(z.string().min(1), z.number().int().safe().positive()),
}).superRefine(({ characters }, context) => {
  const ids = new Set<number>();
  for (const [name, characterId] of Object.entries(characters)) {
    try {
      validateApplauseCanonicalName(name);
    } catch {
      context.addIssue({
        code: 'custom',
        path: ['characters', name],
        message: 'Invalid applause canonical name',
      });
    }
    if (ids.has(characterId)) {
      context.addIssue({
        code: 'custom',
        path: ['characters', name],
        message: 'Public applause character ids must be unique',
      });
    }
    ids.add(characterId);
  }
});
const legacyPublicRegistrySchema = z.object({
  schemaVersion: z.literal(1),
  characters: publicRegistryDataSchema.shape.characters,
});
const currentPublicRegistrySchema = createEnvelopeSchema(
  PUBLIC_APPLAUSE_CHARACTER_REGISTRY_SCHEMA_VERSION,
  publicRegistryDataSchema,
);

export const publicApplauseCharacterRegistryCodec = createVersionedEnvelopeCodec({
  schemaVersion: PUBLIC_APPLAUSE_CHARACTER_REGISTRY_SCHEMA_VERSION,
  dataSchema: publicRegistryDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    legacyPublicRegistrySchema,
    currentPublicRegistrySchema,
  ]),
  migrate: (persisted) => ({ characters: persisted.characters }),
});

export type PublicApplauseCharacterRegistry = z.infer<typeof publicRegistryDataSchema>;

export function validateApplauseCanonicalName(name: string): void {
  if (!name || name.normalize('NFC') !== name) {
    throw new Error(`Invalid applause canonical name: ${JSON.stringify(name)}`);
  }
  if (
    name === '.'
    || name === '..'
    || name.toLowerCase() === 'applause'
    || /[/\\?#%\u0000-\u001f\u007f-\u009f]/u.test(name)
  ) {
    throw new Error(`Unsafe applause canonical name: ${JSON.stringify(name)}`);
  }
  try {
    const encoded = encodeURIComponent(name);
    if (!encoded || decodeURIComponent(encoded) !== name || encoded.includes('/')) {
      throw new Error('unstable path segment');
    }
  } catch (error) {
    throw new Error(`Unencodable applause canonical name: ${JSON.stringify(name)}`, { cause: error });
  }
}

/** The published name-to-ID map: active characters that a published version has. */
export function buildPublicApplauseCharacterRegistry(
  registry: readonly ApplauseCharacterIdentity[],
  publishedCharacterIds: ReadonlySet<number>,
): PublicApplauseCharacterRegistry {
  return {
    characters: Object.fromEntries(registry
      .filter(({ status, characterId }) => status === 'active' && publishedCharacterIds.has(characterId))
      .map(({ name, characterId }) => [name, characterId])),
  };
}

/** Rejects a decoded source registry that disagrees with the identities the datasets hold. */
export function validateApplauseCharacterRegistry(
  registry: readonly ApplauseCharacterIdentity[],
  datasets: Record<
    ConcreteVersionKey,
    { characters: readonly Pick<CharacterRecord, 'id' | 'name'>[] }
  >,
): void {
  for (const { name } of registry) validateApplauseCanonicalName(name);
  const byId = new Map(registry.map((entry) => [entry.characterId, entry]));
  const seenActiveIds = new Set<number>();

  for (const [version, dataset] of Object.entries(datasets)) {
    const versionIds = new Set<number>();
    const versionNames = new Set<string>();
    for (const character of dataset.characters) {
      if (versionIds.has(character.id) || versionNames.has(character.name)) {
        throw new Error(`Duplicate applause identity in ${version}`);
      }
      versionIds.add(character.id);
      versionNames.add(character.name);
      const registered = byId.get(character.id);
      if (!registered) {
        throw new Error(`Unregistered applause character ${character.id} in ${version}`);
      }
      if (registered.name !== character.name) {
        throw new Error(`Applause identity drift for ${character.id} in ${version}`);
      }
      if (registered.status !== 'active') {
        throw new Error(`Retired applause character ${character.id} still exists in ${version}`);
      }
      seenActiveIds.add(character.id);
    }
  }

  for (const entry of registry) {
    if (entry.status === 'active' && !seenActiveIds.has(entry.characterId)) {
      throw new Error(`Active applause character ${entry.characterId} is missing from every supported version`);
    }
  }
}
