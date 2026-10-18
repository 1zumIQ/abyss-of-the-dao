import { describe, expect, it } from 'vitest';
import type { CharacterData } from './index';
import { findCharacterByName } from './index';

const data = {
  schemaVersion: 4,
  sourceVersion: 'v49',
  generatedAt: '2026-06-11T00:00:00.000Z',
  stats: {
    sourceEntries: 2,
    characterCount: 2,
    imageCount: 1,
    excludedEntries: 0,
    namelessCount: 0,
    missingGenderCount: 0,
    missingRealmCount: 0,
    missingImageCount: 1,
  },
  characters: [
    {
      id: 1,
      name: '林若悠',
      aliases: ['玉灵宫圣女'],
      enabled: true,
      sourceComment: '详细人物:林若悠',
      affiliation: '玉灵宫',
      gender: '女',
      world: '仙界',
      realm: '玄仙初期',
      realmTier: '玄仙境',
      rawText: '林若悠 玉灵宫圣女',
      portraits: {
        default: [],
        female: [],
        special: [],
      },
    },
    {
      id: 2,
      name: '乔梦玉',
      aliases: [],
      enabled: true,
      sourceComment: '人物详情：乔梦玉',
      affiliation: '阵天宗',
      gender: '女',
      world: '玄天界',
      realm: '合体后期',
      realmTier: '合体期',
      rawText: '乔梦玉 阵天宗',
      portraits: {
        default: [],
        female: [],
        special: [],
      },
    },
  ],
} satisfies CharacterData;

describe('findCharacterByName', () => {
  it('finds by primary name', () => {
    expect(findCharacterByName(data, '林若悠')?.name).toBe('林若悠');
  });

  it('finds by alias', () => {
    expect(findCharacterByName(data, '玉灵宫圣女')?.name).toBe('林若悠');
  });

  it('returns null for empty or missing names', () => {
    expect(findCharacterByName(data, '')).toBeNull();
    expect(findCharacterByName(data, '   ')).toBeNull();
    expect(findCharacterByName(data, '不存在')).toBeNull();
    expect(findCharacterByName(data, null)).toBeNull();
    expect(findCharacterByName(data, undefined)).toBeNull();
    expect(findCharacterByName(null, '林若悠')).toBeNull();
    expect(findCharacterByName(undefined, '林若悠')).toBeNull();
  });
});
