import fs from 'node:fs';
import path from 'node:path';
import { CONCRETE_VERSION_KEYS, type ConcreteVersionKey } from '../src/config/versions';
import type { CharacterData } from '../src/domain/character';
import {
  buildPublicApplauseCharacterRegistry,
  parseApplauseCharacterRegistry,
  validateApplauseCanonicalName,
  validateApplauseCharacterRegistry,
} from './applause-character-registry';

function currentDatasets(): Record<ConcreteVersionKey, Pick<CharacterData, 'characters'>> {
  const datasets = {} as Record<ConcreteVersionKey, Pick<CharacterData, 'characters'>>;
  for (const version of CONCRETE_VERSION_KEYS) {
    const index = JSON.parse(fs.readFileSync(
      path.resolve(process.cwd(), `src/gen/datasets/${version}/index.json`),
      'utf8',
    )) as { characters: Array<{ id: number; name: string }> };
    datasets[version] = {
      characters: index.characters.map((character) => ({
        ...character,
        aliases: [],
        enabled: true,
        sourceComment: '',
        affiliation: '',
        gender: '未知' as const,
        world: '未知' as const,
        realm: '',
        realmTier: '未知' as const,
        rawText: '',
        image: '',
      })),
    };
  }
  return datasets;
}

describe('applause character registry', () => {
  const registryValue = JSON.parse(fs.readFileSync(
    path.resolve(process.cwd(), 'data/applause-character-registry.json'),
    'utf8',
  )) as unknown;

  it('pins the current 166-character union without identity drift', () => {
    const registry = validateApplauseCharacterRegistry(registryValue, currentDatasets());
    expect(registry.characters).toHaveLength(166);
    expect(registry.characters.every((entry) => entry.status === 'active')).toBe(true);
    expect(buildPublicApplauseCharacterRegistry(registry)).toMatchObject({
      schemaVersion: 1,
      characters: {
        林若悠: 2,
        宫银叶: 3,
      },
    });
  });

  it('rejects duplicate ids while building the public name-to-id map', () => {
    expect(() => buildPublicApplauseCharacterRegistry({
      schemaVersion: 1,
      characters: [
        { characterId: 2, name: '林若悠', status: 'active' },
        { characterId: 2, name: '宫银叶', status: 'active' },
      ],
    })).toThrow('Duplicate applause registry characterId: 2');
  });

  it('omits retired identities from the public name-to-id map', () => {
    expect(buildPublicApplauseCharacterRegistry({
      schemaVersion: 1,
      characters: [
        { characterId: 2, name: '林若悠', status: 'active' },
        { characterId: 3, name: '宫银叶', status: 'retired' },
      ],
    })).toEqual({
      schemaVersion: 1,
      characters: { 林若悠: 2 },
    });
  });

  it('rejects unsafe canonical path names', () => {
    for (const name of ['', '.', '..', 'applause', 'ApPlAuSe', 'a/b', 'a\\b', 'a?b', 'a#b', 'a%b', 'e\u0301', '\u0000']) {
      expect(() => validateApplauseCanonicalName(name)).toThrow();
    }
    expect(() => validateApplauseCanonicalName('应无忧')).not.toThrow();
  });

  it('does not infer missing active entries as tombstones', () => {
    const registry = parseApplauseCharacterRegistry(registryValue);
    const missingId = registry.characters[0].characterId;
    const datasets = currentDatasets();
    for (const version of CONCRETE_VERSION_KEYS) {
      datasets[version].characters = datasets[version].characters.filter((item) => item.id !== missingId);
    }
    expect(() => validateApplauseCharacterRegistry(registry, datasets)).toThrow(/missing from every supported version/);
  });
});
