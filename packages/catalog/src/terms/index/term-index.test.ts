import { describe, expect, it } from 'vitest';
import {
  TERM_INDEX_SCHEMA_VERSION,
  buildTermIndex,
  decodeTermIndex,
  decodeTermIndexJson,
  encodeTermIndex,
  type TermIndex,
  type TermRecord,
} from '@daoyuan/catalog/terms/index';
import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import type { LoreRecord } from '@daoyuan/catalog/lore/domain';

const baseCharacter: CharacterRecord = {
  id: 1,
  name: '林雪',
  aliases: ['广寒宫圣女', '雪儿', ''],
  enabled: true,
  sourceComment: '',
  description: '广寒宫圣女，天资极高。',
  identity: '广寒宫圣女',
  position: '',
  appearance: '',
  personality: '',
  ability: '',
  deeds: '',
  affiliation: '广寒宫',
  gender: '女',
  world: '玄天界',
  realm: '金丹期',
  realmTier: '金丹期',
  rawText: '林雪，广寒宫圣女。',
  image: 'https://cdn.daoyuan.mayuworld.com/characters/images/linxue.webp',
  imageThumb: 'https://cdn.daoyuan.mayuworld.com/characters/images/thumbs/linxue.webp',
  imageThumbSize: { width: 240, height: 320 },
};

const baseLore: LoreRecord = {
  id: 10,
  category: '境界体系',
  title: '境界',
  keys: ['炼气期', '筑基期', ''],
  enabled: true,
  sourceComment: '',
  rawText: '境界体系用于描述修为层次。\n\n第二段不应进入短摘要。',
};

describe('buildTermIndex', () => {
  it('emits character terms, metadata, canonical href, and embed href', () => {
    const index = buildTermIndex({
      version: 'v52',
      generatedAt: '2026-07-06T00:00:00.000Z',
      canonicalOrigin: 'https://daoyuan.mayuworld.com',
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      appOrigin: 'https://preview.daoyuan.example.com',
      characters: [baseCharacter],
      loreEntries: [],
    });

    expect(encodeTermIndex(index).schemaVersion).toBe(TERM_INDEX_SCHEMA_VERSION);
    expect(index.sourceVersion).toBe('v52');
    expect(index.assetOrigin).toBe('https://cdn.daoyuan.mayuworld.com');
    expect(index.appOrigin).toBe('https://preview.daoyuan.example.com');
    expect(index.records).toContainEqual<TermRecord>({
      id: 'character:林雪',
      kind: 'character',
      title: '林雪',
      terms: ['林雪', '广寒宫圣女', '雪儿'],
      summary: '广寒宫圣女，天资极高。',
      href: 'https://preview.daoyuan.example.com/v52/characters/%E6%9E%97%E9%9B%AA',
      embedHref: 'https://preview.daoyuan.example.com/embed/v52/characters/%E6%9E%97%E9%9B%AA',
      imageThumb: 'https://cdn.daoyuan.mayuworld.com/characters/images/thumbs/linxue.webp',
      imageThumbSize: { width: 240, height: 320 },
      priority: 10,
    });
  });

  it('uses the same character summary as the gallery card body', () => {
    const index = buildTermIndex({
      version: 'v52',
      generatedAt: '2026-07-06T00:00:00.000Z',
      canonicalOrigin: 'https://daoyuan.mayuworld.com',
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      appOrigin: 'https://daoyuan.mayuworld.com',
      characters: [baseCharacter],
      loreEntries: [],
    });

    expect(index.records.find((record) => record.id === 'character:林雪')?.summary)
      .toBe('广寒宫圣女，天资极高。');
  });

  it('emits lore title and key terms with route-escaped URLs', () => {
    const index = buildTermIndex({
      version: 'v52',
      generatedAt: '2026-07-06T00:00:00.000Z',
      canonicalOrigin: 'https://daoyuan.mayuworld.com',
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      appOrigin: 'https://preview.daoyuan.example.com',
      characters: [],
      loreEntries: [baseLore],
    });

    expect(index.records).toContainEqual<TermRecord>({
      id: 'lore:境界体系:10',
      kind: 'lore',
      title: '境界',
      terms: ['境界', '炼气期', '筑基期'],
      summary: '境界体系 · 境界体系用于描述修为层次。',
      href: 'https://preview.daoyuan.example.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
      embedHref: 'https://preview.daoyuan.example.com/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
      category: '境界体系',
      priority: 20,
    });
  });

  it('uses curated summaries when a summary map is provided', () => {
    const index = buildTermIndex({
      version: 'v52',
      generatedAt: '2026-07-06T00:00:00.000Z',
      canonicalOrigin: 'https://daoyuan.mayuworld.com',
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      appOrigin: 'https://preview.daoyuan.example.com',
      characters: [baseCharacter],
      loreEntries: [baseLore],
      summariesById: {
        'character:林雪': '广寒宫圣女，剑道天才。',
        'lore:境界体系:10': '修士修为阶位体系。',
      },
    });

    expect(index.records.find((record) => record.id === 'character:林雪')?.summary)
      .toBe('广寒宫圣女，剑道天才。');
    expect(index.records.find((record) => record.id === 'lore:境界体系:10')?.summary)
      .toBe('修士修为阶位体系。');
  });
});

describe('term index codec', () => {
  const currentIndex: TermIndex = {
    sourceVersion: 'v52',
    generatedAt: '2026-07-06T00:00:00.000Z',
    canonicalOrigin: 'https://daoyuan.mayuworld.com',
    assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
    appOrigin: 'https://preview.daoyuan.example.com',
    records: [],
  };

  it('migrates v1 by deriving asset and app origins from canonicalOrigin', () => {
    const decoded = decodeTermIndex({
      schemaVersion: 1,
      sourceVersion: 'v52',
      generatedAt: '2026-07-06T00:00:00Z',
      canonicalOrigin: 'https://daoyuan.mayuworld.com/',
      records: [],
    });

    expect(decoded).toEqual({
      schemaVersion: TERM_INDEX_SCHEMA_VERSION,
      data: {
        ...currentIndex,
        assetOrigin: 'https://daoyuan.mayuworld.com',
        appOrigin: 'https://daoyuan.mayuworld.com',
      },
    });
  });

  it('migrates v2 and normalizes timestamps, origins, terms, and additive fields', () => {
    const decoded = decodeTermIndex({
      schemaVersion: 2,
      ...currentIndex,
      generatedAt: '2026-07-06T08:00:00+08:00',
      appOrigin: 'https://preview.daoyuan.example.com/',
      futureTopLevelField: true,
      records: [{
        id: ' character:林雪 ',
        kind: 'character',
        title: ' 林雪 ',
        terms: [' 林雪 ', '林雪'],
        summary: ' 广寒宫圣女 ',
        href: ' https://daoyuan.mayuworld.com/v52/characters/linxue ',
        embedHref: ' https://daoyuan.mayuworld.com/embed/v52/characters/linxue ',
        futureRecordField: true,
      }],
    });

    expect(decoded.data).toEqual({
      ...currentIndex,
      records: [{
        id: 'character:林雪',
        kind: 'character',
        title: '林雪',
        terms: ['林雪'],
        summary: '广寒宫圣女',
        href: 'https://daoyuan.mayuworld.com/v52/characters/linxue',
        embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/linxue',
      }],
    });
  });

  it('round-trips only the current v3 envelope through the encoder', () => {
    const encoded = encodeTermIndex(currentIndex);

    expect(encoded).toEqual({
      schemaVersion: TERM_INDEX_SCHEMA_VERSION,
      data: currentIndex,
    });
    expect(decodeTermIndexJson(JSON.stringify(encoded))).toEqual(encoded);
    expect(decodeTermIndex({
      ...encoded,
      futureEnvelopeField: true,
      data: { ...encoded.data, futureDataField: true },
    })).toEqual(encoded);
  });

  it('rejects malformed and unknown future schema versions', () => {
    expect(() => decodeTermIndex({ schemaVersion: 4, data: currentIndex })).toThrow();
    expect(() => decodeTermIndex({
      schemaVersion: 2,
      ...currentIndex,
      sourceVersion: 'v999',
    })).toThrow();
    expect(() => decodeTermIndex({
      schemaVersion: TERM_INDEX_SCHEMA_VERSION,
      data: { ...currentIndex, generatedAt: 'not-a-date' },
    })).toThrow();
    expect(() => decodeTermIndexJson('{')).toThrow();
  });
});
