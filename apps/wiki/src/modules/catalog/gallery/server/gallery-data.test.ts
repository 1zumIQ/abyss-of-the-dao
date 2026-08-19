import { describe, expect, it, vi } from 'vitest';
import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import {
  projectGalleryCharacter,
  loadVersionGalleryData,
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
  images: [{
      theme: 'default',
      tags: [],
      url: 'portrait.webp',
      width: 1024,
      height: 1536,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
      og: {
        url: 'portrait.og.jpg',
        width: 512,
        height: 768,
      },
    }, {
      theme: 'winter',
      tags: [],
      url: 'portrait-second.webp',
      width: 1024,
      height: 1536,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
      og: {
        url: 'portrait-second.og.jpg',
        width: 512,
        height: 768,
      },
    }, {
      theme: 'female',
      tags: [],
      url: 'female.webp',
      width: 1024,
      height: 1536,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
      og: {
        url: 'female.og.jpg',
        width: 512,
        height: 768,
      },
    }, {
      theme: 'special',
      tags: [],
      url: 'special.webp',
      width: 1024,
      height: 1536,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
      og: {
        url: 'special.og.jpg',
        width: 512,
        height: 768,
      },
    }, {
      theme: 'special',
      tags: [],
      url: 'special-second.webp',
      width: 1024,
      height: 1536,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
      og: {
        url: 'special-second.og.jpg',
        width: 512,
        height: 768,
      },
    }],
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
      portrait: {
        url: 'portrait.webp',
        width: 1024,
        height: 1536,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
      femalePortrait: {
        url: 'female.webp',
        width: 1024,
        height: 1536,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
      specialPortrait: {
        url: 'special.webp',
        width: 1024,
        height: 1536,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
      cardSummary: '玉灵宫圣女',
    });
    expect(projected).not.toHaveProperty('searchText');
    expect(serialized).not.toContain('空明幻体可穿透上古结界');
    expect(serialized).not.toContain('sourceComment');
    expect(serialized).not.toContain('portrait.og.jpg');
    expect(serialized).not.toContain('female.og.jpg');
    expect(serialized).not.toContain('portrait-second.webp');
    expect(serialized).not.toContain('special.og.jpg');
    expect(serialized).not.toContain('special-second.webp');
    expect(serialized).not.toContain('rawText');
    expect(serialized).not.toContain('searchText');
    expect(serialized).not.toContain('"description"');
  });

  it('renders an unavailable featured Top N instead of failing when the applause runtime is unavailable', async () => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', undefined);
    vi.stubEnv('KV_REST_API_URL', undefined);
    vi.stubEnv('KV_REST_API_TOKEN', undefined);
    vi.stubEnv('APPLAUSE_IP_HMAC_SECRET', undefined);
    const data = await loadVersionGalleryData('v51');

    expect(data.sourceVersion).toBe('v51');
    expect(data.characters.length).toBeGreaterThan(0);
    expect(data.featuredTop).toEqual({ state: 'unavailable' });
  });
});
