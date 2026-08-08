import { describe, expect, it } from 'vitest';

import { characterRecordSchema } from './contracts';

const character = {
  id: 2,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  enabled: true,
  sourceComment: '详细人物:林若悠',
  affiliation: '玉灵宫',
  gender: '女',
  world: '仙界',
  realm: '玄仙初期',
  realmTier: '玄仙境',
  rawText: '人物资料',
  portraits: {
    default: [{
      url: 'https://example.com/lin.webp',
      width: 1024,
      height: 1536,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
      og: {
        url: 'https://example.com/lin-og.jpg',
        width: 512,
        height: 768,
      },
    }],
    female: [],
    special: [],
  },
} as const;

describe('CharacterRecord contract', () => {
  it('decodes the focused public character shape', () => {
    expect(characterRecordSchema.parse(character)).toEqual(character);
  });

  it('fails closed for malformed nested assets and unknown fields', () => {
    expect(characterRecordSchema.safeParse({
      ...character,
      portraits: {
        ...character.portraits,
        default: [{ ...character.portraits.default[0], width: 0 }],
      },
    }).success).toBe(false);
    expect(characterRecordSchema.safeParse({ ...character, future: true }).success)
      .toBe(false);
  });
});

