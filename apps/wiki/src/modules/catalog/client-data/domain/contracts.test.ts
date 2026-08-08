import { describe, expect, it } from 'vitest';

import {
  FORTUNE_DESCRIPTIONS_SCHEMA_VERSION,
  MODAL_CHARACTER_ASSET_SCHEMA_VERSION,
  fortuneDescriptionsCodec,
  fortuneDescriptionsPath,
  modalCharacterAssetCodec,
  modalCharacterAssetPath,
  modalLinksAssetCodec,
  modalLinksAssetPath,
} from './contracts';

const GENERATED_AT = '2026-07-16T11:36:40.000Z';
const REVISION = `sha256:${'a'.repeat(64)}` as `sha256:${string}`;

describe('Wiki Catalog detail projection contracts', () => {
  it('decodes the retained Fortune descriptions boundary', () => {
    const encoded = fortuneDescriptionsCodec.encode({
      sourceVersion: 'v52',
      generatedAt: GENERATED_AT,
      descriptions: [{ id: 1, description: '大吉' }],
    });

    expect(encoded.schemaVersion).toBe(FORTUNE_DESCRIPTIONS_SCHEMA_VERSION);
    expect(fortuneDescriptionsCodec.decode(encoded)).toEqual(encoded);
    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 2,
      data: encoded.data,
    })).toThrow();
  });

  it('rejects duplicate identities and invalid timestamps', () => {
    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: [
          { id: 1, description: '大吉' },
          { id: 1, description: '重复' },
        ],
      },
    })).toThrow();
    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: 'not-a-date',
        descriptions: [],
      },
    })).toThrow();
  });

  it('pins retained detail URLs to their projection revision', () => {
    expect(fortuneDescriptionsPath('v51', REVISION)).toBe(
      `/api/v1/catalog/v51/fortunes/descriptions?revision=${encodeURIComponent(REVISION)}`,
    );
  });

  it('decodes current modal asset envelopes and rejects future versions', () => {
    const character = {
      id: 2,
      name: '林若悠',
      aliases: ['玉灵宫圣女'],
      enabled: true,
      sourceComment: '人物设定',
      affiliation: '玉灵宫',
      gender: '女' as const,
      world: '仙界' as const,
      realm: '玄仙初期',
      realmTier: '玄仙境' as const,
      rawText: '人物正文',
      portraits: { default: [], female: [], special: [] },
    };
    const encoded = modalCharacterAssetCodec.encode({
      sourceVersion: 'v52',
      generatedAt: GENERATED_AT,
      character,
      versionsWithCharacter: ['v51', 'v52'],
    });

    expect(encoded.schemaVersion).toBe(MODAL_CHARACTER_ASSET_SCHEMA_VERSION);
    expect(modalCharacterAssetCodec.decode(encoded).data.character).toEqual(character);
    expect(() => modalCharacterAssetCodec.decode({
      ...encoded,
      schemaVersion: 2,
    })).toThrow();
    expect(() => modalCharacterAssetCodec.decode({
      ...encoded,
      data: { ...encoded.data, versionsWithCharacter: ['v51'] },
    })).toThrow();
  });

  it('validates compact modal links and pins both assets to content hashes', () => {
    const links = modalLinksAssetCodec.encode({
      sourceVersion: 'v52',
      generatedAt: GENERATED_AT,
      charactersForNavigation: [{ id: 2, name: '林若悠', aliases: [] }],
      loreEntriesForLinks: [{
        id: 7,
        category: '功法神通',
        title: '空明幻体',
        keys: ['空明幻体'],
      }],
    });

    expect(modalLinksAssetCodec.decode(links)).toEqual(links);
    expect(modalCharacterAssetPath('v52', 2, REVISION)).toBe(
      `/_daoyuan/catalog-modal/v52/characters/2.${'a'.repeat(64)}.json`,
    );
    expect(modalLinksAssetPath('v52', REVISION)).toBe(
      `/_daoyuan/catalog-modal/v52/links.${'a'.repeat(64)}.json`,
    );
    expect(() => modalLinksAssetPath('v52', 'sha256:short')).toThrow();
  });
});
