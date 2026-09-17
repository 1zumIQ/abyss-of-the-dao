import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REGISTERED_VERSION_KEYS, type ConcreteVersionKey } from '@daoyuan/catalog/versioning';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import {
  buildPublicApplauseCharacterRegistry,
  parseApplauseCharacterRegistry,
  publicApplauseCharacterRegistryCodec,
  validateApplauseCanonicalName,
  validateApplauseCharacterRegistry,
} from './applause-character-registry';
import { catalogDataPackageRoot, monorepoRoot } from '@daoyuan/catalog-data/paths';
import { datasetIndexCodec } from '@daoyuan/catalog-data/artifacts';

type CharacterIdentityDataset = {
  characters: readonly Pick<CharacterRecord, 'id' | 'name'>[];
};

function currentDatasets(): Record<ConcreteVersionKey, CharacterIdentityDataset> {
  const datasets = {} as Record<ConcreteVersionKey, CharacterIdentityDataset>;
  for (const version of REGISTERED_VERSION_KEYS) {
    const index = datasetIndexCodec.decode(JSON.parse(fs.readFileSync(
      path.join(catalogDataPackageRoot, `generated/catalog/${version}/index.json`),
      'utf8',
    )) as unknown).data;
    datasets[version] = {
      characters: index.characters,
    };
  }
  return datasets;
}

describe('applause character registry', () => {
  const registryValue = JSON.parse(fs.readFileSync(
    path.join(monorepoRoot, 'packages/catalog/src/applause/domain/character-registry.json'),
    'utf8',
  )) as unknown;

  it('validates the current identity union without pinning its size', () => {
    const registry = validateApplauseCharacterRegistry(registryValue, currentDatasets());
    const publishedCharacterIds = new Set(registry.characters.map(({ characterId }) => characterId));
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

  it('reads frozen shipped v1 flat and v2 envelope public registry bytes', () => {
    // Frozen bytes of the shipped flat v1 writer and the v2 envelope writer;
    // each decode normalizes onto the current v2 envelope
    // (schema-evolution.md §7.2).
    const frozenLegacyBytes = '{"schemaVersion":1,"characters":{"林若悠":2,"宫银叶":3}}';
    const frozenEnvelopeBytes = '{"schemaVersion":2,"data":{"characters":{"林若悠":2,"宫银叶":3}}}';
    const expected = { schemaVersion: 2, data: { characters: { 林若悠: 2, 宫银叶: 3 } } };

    expect(decodeFrozenBytes(publicApplauseCharacterRegistryCodec, frozenLegacyBytes))
      .toEqual(expected);
    expect(decodeFrozenBytes(publicApplauseCharacterRegistryCodec, frozenEnvelopeBytes))
      .toEqual(expected);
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
