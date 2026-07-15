import type { ConcreteVersionKey } from '@/modules/catalog/versioning';
import type { CharacterData } from '@/modules/catalog/character/domain';

export type ApplauseRegistryEntry = {
  characterId: number;
  name: string;
  status: 'active' | 'retired';
};

export type ApplauseRegistry = {
  schemaVersion: 1;
  characters: ApplauseRegistryEntry[];
};

export type PublicApplauseCharacterRegistry = {
  schemaVersion: 1;
  characters: Record<string, number>;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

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
  } catch {
    throw new Error(`Unencodable applause canonical name: ${JSON.stringify(name)}`);
  }
}

export function parseApplauseCharacterRegistry(value: unknown): ApplauseRegistry {
  if (!isPlainObject(value) || value.schemaVersion !== 1 || !Array.isArray(value.characters)) {
    throw new Error('Invalid data/catalog/applause/character-registry.json');
  }
  if (Object.keys(value).some((key) => key !== 'schemaVersion' && key !== 'characters')) {
    throw new Error('Unknown applause character registry field');
  }

  const ids = new Set<number>();
  const names = new Set<string>();
  let previousId = -1;
  const characters = value.characters.map((raw): ApplauseRegistryEntry => {
    if (!isPlainObject(raw)) throw new Error('Invalid applause registry entry');
    const keys = Object.keys(raw);
    if (keys.length !== 3 || keys.some((key) => !['characterId', 'name', 'status'].includes(key))) {
      throw new Error('Invalid applause registry entry fields');
    }
    const { characterId, name, status } = raw;
    if (
      !Number.isSafeInteger(characterId)
      || (characterId as number) <= 0
      || typeof name !== 'string'
      || (status !== 'active' && status !== 'retired')
    ) {
      throw new Error('Invalid applause registry entry value');
    }
    validateApplauseCanonicalName(name);
    if (ids.has(characterId as number)) {
      throw new Error(`Duplicate applause registry characterId: ${characterId}`);
    }
    if (names.has(name)) {
      throw new Error(`Duplicate applause registry name: ${JSON.stringify(name)}`);
    }
    if ((characterId as number) <= previousId) {
      throw new Error('Applause registry must remain sorted by ascending characterId');
    }
    previousId = characterId as number;
    ids.add(characterId as number);
    names.add(name);
    return { characterId: characterId as number, name, status };
  });

  return { schemaVersion: 1, characters };
}

export function buildPublicApplauseCharacterRegistry(
  registry: ApplauseRegistry,
  publishedCharacterIds: ReadonlySet<number>,
): PublicApplauseCharacterRegistry {
  const ids = new Set<number>();
  const names = new Set<string>();
  const activeEntries: Array<[string, number]> = [];

  for (const entry of registry.characters) {
    if (ids.has(entry.characterId)) {
      throw new Error(`Duplicate applause registry characterId: ${entry.characterId}`);
    }
    if (names.has(entry.name)) {
      throw new Error(`Duplicate applause registry name: ${JSON.stringify(entry.name)}`);
    }
    ids.add(entry.characterId);
    names.add(entry.name);

    if (entry.status === 'active' && publishedCharacterIds.has(entry.characterId)) {
      activeEntries.push([entry.name, entry.characterId]);
    }
  }

  return {
    schemaVersion: 1,
    characters: Object.fromEntries(activeEntries),
  };
}

export function validateApplauseCharacterRegistry(
  registryValue: unknown,
  datasets: Record<ConcreteVersionKey, Pick<CharacterData, 'characters'>>,
): ApplauseRegistry {
  const registry = parseApplauseCharacterRegistry(registryValue);
  const byId = new Map(registry.characters.map((entry) => [entry.characterId, entry]));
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

  for (const entry of registry.characters) {
    if (entry.status === 'active' && !seenActiveIds.has(entry.characterId)) {
      throw new Error(`Active applause character ${entry.characterId} is missing from every supported version`);
    }
    if (entry.status === 'retired' && seenActiveIds.has(entry.characterId)) {
      throw new Error(`Retired applause character ${entry.characterId} must be reactivated explicitly`);
    }
  }

  return registry;
}
