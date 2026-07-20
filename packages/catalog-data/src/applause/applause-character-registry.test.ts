import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REGISTERED_VERSION_KEYS, type ConcreteVersionKey } from '@daoyuan/catalog/versioning';
import type { CharacterData } from '@daoyuan/catalog/character/domain';
import {
  buildPublicApplauseCharacterRegistry,
  parseApplauseCharacterRegistry,
  publicApplauseCharacterRegistryCodec,
  validateApplauseCanonicalName,
  validateApplauseCharacterRegistry,
} from './applause-character-registry';
import { catalogDataPackageRoot, monorepoRoot } from '@daoyuan/catalog-data/paths';
import { datasetIndexCodec } from '@daoyuan/catalog-data/artifacts';

function currentDatasets(): Record<ConcreteVersionKey, Pick<CharacterData, 'characters'>> {
  const datasets = {} as Record<ConcreteVersionKey, Pick<CharacterData, 'characters'>>;
  for (const version of REGISTERED_VERSION_KEYS) {
    const index = datasetIndexCodec.decode(JSON.parse(fs.readFileSync(
      path.join(catalogDataPackageRoot, `generated/catalog/${version}/index.json`),
      'utf8',
    )) as unknown).data;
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
    path.join(monorepoRoot, 'packages/catalog/src/applause/domain/character-registry.json'),
    'utf8',
  )) as unknown;

  it('pins the current 166-character union without identity drift', () => {
    const registry = validateApplauseCharacterRegistry(registryValue, currentDatasets());
    const publishedCharacterIds = new Set(registry.characters.map(({ characterId }) => characterId));
    expect(registry.characters).toHaveLength(166);
    expect(registry.characters.every((entry) => entry.status === 'active')).toBe(true);
    expect(buildPublicApplauseCharacterRegistry(registry, publishedCharacterIds)).toMatchObject({
      characters: {
        林若悠: 2,
        宫银叶: 3,
      },
    });
  });

  it('rejects duplicate ids while building the public name-to-id map', () => {
    expect(() => buildPublicApplauseCharacterRegistry({
      characters: [
        { characterId: 2, name: '林若悠', status: 'active' },
        { characterId: 2, name: '宫银叶', status: 'active' },
      ],
    }, new Set([2]))).toThrow('Duplicate applause registry characterId: 2');
  });

  it('omits retired identities from the public name-to-id map', () => {
    expect(buildPublicApplauseCharacterRegistry({
      characters: [
        { characterId: 2, name: '林若悠', status: 'active' },
        { characterId: 3, name: '宫银叶', status: 'retired' },
      ],
    }, new Set([2, 3]))).toEqual({
      characters: { 林若悠: 2 },
    });
  });

  it('omits active identities that only belong to staged datasets', () => {
    expect(buildPublicApplauseCharacterRegistry({
      characters: [
        { characterId: 2, name: '林若悠', status: 'active' },
        { characterId: 999, name: '未发布人物', status: 'active' },
      ],
    }, new Set([2]))).toEqual({
      characters: { 林若悠: 2 },
    });
  });

  it('decodes legacy and current public registry envelopes and rejects future versions', () => {
    expect(publicApplauseCharacterRegistryCodec.decode({
      schemaVersion: 1,
      characters: { 林若悠: 2 },
      legacyAddition: true,
    })).toEqual({
      schemaVersion: 2,
      data: { characters: { 林若悠: 2 } },
    });

    expect(publicApplauseCharacterRegistryCodec.decode({
      schemaVersion: 2,
      data: { characters: { 林若悠: 2 }, additiveData: true },
      additiveEnvelope: true,
    })).toEqual({
      schemaVersion: 2,
      data: { characters: { 林若悠: 2 } },
    });
    expect(publicApplauseCharacterRegistryCodec.safeDecode({
      schemaVersion: 3,
      data: { characters: { 林若悠: 2 } },
    }).success).toBe(false);
    expect(publicApplauseCharacterRegistryCodec.safeDecode({
      schemaVersion: 2,
      data: { characters: { 林若悠: 2, 宫银叶: 2 } },
    }).success).toBe(false);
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
    for (const version of REGISTERED_VERSION_KEYS) {
      datasets[version].characters = datasets[version].characters.filter((item) => item.id !== missingId);
    }
    expect(() => validateApplauseCharacterRegistry(registryValue, datasets)).toThrow(/missing from every supported version/);
  });
});
