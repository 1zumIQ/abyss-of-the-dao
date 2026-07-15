import { buildTermIndex, type TermRecord } from '@/modules/catalog/terms/index';
import type { CharacterRecord } from '@/modules/catalog/character/domain';
import type { LoreRecord } from '@/modules/catalog/lore/domain';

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

    expect(index.schemaVersion).toBe(2);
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
