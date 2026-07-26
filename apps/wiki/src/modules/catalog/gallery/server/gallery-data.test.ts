import { describe, expect, it } from 'vitest';
import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import {
  projectGalleryCharacter,
  projectGallerySearchIndexEntry,
} from './gallery-data';

const character = {
  id: 2,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  enabled: true,
  sourceComment: '详细人物:林若悠',
  description: '玉灵宫圣女',
  affiliation: '玉灵宫',
  affiliations: ['玉灵宫'],
  gender: '男',
  world: '仙界',
  realm: '玄仙初期',
  realmTier: '玄仙境',
  rawText: '空明幻体可穿透上古结界。',
  image: 'portrait.webp',
  imageSize: { width: 1024, height: 1536 },
  imageOg: 'portrait.og.jpg',
  imageOgSize: { width: 512, height: 768 },
  imageThumb: 'portrait.thumb.webp',
  imageThumbSize: { width: 512, height: 768 },
  portraitVariants: {
    female: {
      image: 'female.webp',
      imageSize: { width: 1024, height: 1536 },
      imageOg: 'female.og.jpg',
      imageOgSize: { width: 512, height: 768 },
      imageThumb: 'female.thumb.webp',
      imageThumbSize: { width: 512, height: 768 },
    },
  },
} satisfies CharacterRecord;

describe('Gallery data projection', () => {
  it('serializes only fields consumed by the interactive Gallery', () => {
    const projected = projectGalleryCharacter(character);
    const serialized = JSON.stringify(projected);

    expect(projected).toMatchObject({
      id: 2,
      name: '林若悠',
      aliases: ['玉灵宫圣女'],
      affiliation: '玉灵宫',
      affiliations: ['玉灵宫'],
      gender: '男',
      world: '仙界',
      realm: '玄仙初期',
      realmTier: '玄仙境',
      image: 'portrait.webp',
      imageThumb: 'portrait.thumb.webp',
      cardSummary: '玉灵宫圣女',
    });
    expect(projected.portraitVariants?.female).toEqual({
      image: 'female.webp',
      imageSize: { width: 1024, height: 1536 },
      imageThumb: 'female.thumb.webp',
      imageThumbSize: { width: 512, height: 768 },
    });
    expect(projected).not.toHaveProperty('searchText');
    expect(serialized).not.toContain('空明幻体可穿透上古结界');
    expect(serialized).not.toContain('sourceComment');
    expect(serialized).not.toContain('imageOg');
    expect(serialized).not.toContain('rawText');
    expect(serialized).not.toContain('searchText');
    expect(serialized).not.toContain('"description"');
  });

  it('projects the full-text search index without leaking card fields', () => {
    const projected = projectGallerySearchIndexEntry(character);

    expect(Object.keys(projected)).toEqual(['id', 'searchText']);
    expect(projected.id).toBe(character.id);
    expect(projected.searchText).toContain(character.rawText);
    expect(projected.searchText).toContain(character.name);
    expect(projected.searchText).toContain(character.aliases[0]);
    expect(projected).not.toHaveProperty('cardSummary');
    expect(projected).not.toHaveProperty('image');
  });
});
