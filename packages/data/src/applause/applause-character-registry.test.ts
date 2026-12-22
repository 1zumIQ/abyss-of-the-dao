import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REGISTERED_VERSION_KEYS, type ConcreteVersionKey } from '@daoyuan/content/versioning';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import {
  buildPublicApplauseCharacterRegistry,
  publicApplauseCharacterRegistryCodec,
  validateApplauseCanonicalName,
  validateApplauseCharacterRegistry,
} from './applause-character-registry';
import { catalogDataPackageRoot } from '@daoyuan/data/paths';
import { datasetIndexCodec } from '@daoyuan/data/artifacts';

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
  it('validates the current identity union without pinning its size', () => {
    expect(() => validateApplauseCharacterRegistry(APPLAUSE_CHARACTERS, currentDatasets())).not.toThrow();
    const publishedCharacterIds = new Set(APPLAUSE_CHARACTERS.map(({ characterId }) => characterId));
    expect(APPLAUSE_CHARACTERS.every((entry) => entry.status === 'active')).toBe(true);
    expect(buildPublicApplauseCharacterRegistry(APPLAUSE_CHARACTERS, publishedCharacterIds)).toMatchObject({
      characters: {
        林若悠: 2,
        宫银叶: 3,
      },
    });
  });

  it.each([
    ['an unsafe name', [{ characterId: 2, name: '林/若悠', status: 'active' as const }], /Unsafe applause canonical name/],
    ['a drifted name', [{ characterId: 2, name: '林若', status: 'active' as const }], /identity drift for 2/],
    ['a retired character that still exists', [{ characterId: 2, name: '林若悠', status: 'retired' as const }], /Retired applause character 2/],
    ['an unregistered character', [], /Unregistered applause character 2/],
  ])('rejects a source registry with %s', (_label, registry, message) => {
    const datasets = Object.fromEntries(REGISTERED_VERSION_KEYS.map((version) => [
      version, { characters: [{ id: 2, name: '林若悠' }] },
    ])) as unknown as Record<ConcreteVersionKey, CharacterIdentityDataset>;
    expect(() => validateApplauseCharacterRegistry(registry, datasets)).toThrow(message);
  });

  it('omits retired identities from the public name-to-id map', () => {
    expect(buildPublicApplauseCharacterRegistry([
      { characterId: 2, name: '林若悠', status: 'active' },
      { characterId: 3, name: '宫银叶', status: 'retired' },
    ], new Set([2, 3]))).toEqual({
      characters: { 林若悠: 2 },
    });
  });

  it('omits active identities that only belong to staged datasets', () => {
    expect(buildPublicApplauseCharacterRegistry([
      { characterId: 2, name: '林若悠', status: 'active' },
      { characterId: 999, name: '未发布人物', status: 'active' },
    ], new Set([2]))).toEqual({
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
    const missingId = APPLAUSE_CHARACTERS[0]!.characterId;
    const datasets = currentDatasets();
    for (const version of REGISTERED_VERSION_KEYS) {
      datasets[version].characters = datasets[version].characters.filter((item) => item.id !== missingId);
    }
    expect(() => validateApplauseCharacterRegistry(APPLAUSE_CHARACTERS, datasets)).toThrow(/missing from every supported version/);
  });
});
