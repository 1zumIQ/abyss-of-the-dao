import { describe, expect, it } from 'vitest';
import { characterPath } from '@daoyuan/content/character/routes';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import { resolveEmbedModalPath, resolveEmbedModalRoute } from './embed-modal-routes';

const loreEntry = {
  id: 10,
  category: '境界体系' as const,
  title: '境界',
};

const slashLoreEntry = {
  id: 1,
  category: '其它底层机制' as const,
  title: '秘境/遗迹生成',
};

describe('embed modal route helpers', () => {
  it('builds embed character and lore URLs', () => {
    expect(resolveEmbedModalPath(characterPath('v52', '林雪'))).toBe('/embed/v52/characters/%E6%9E%97%E9%9B%AA');
    expect(resolveEmbedModalPath(loreEntryPath('v52', loreEntry))).toBe('/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
    expect(resolveEmbedModalPath(loreEntryPath('v52', slashLoreEntry))).toBe('/embed/v52/lore/%E5%85%B6%E5%AE%83%E5%BA%95%E5%B1%82%E6%9C%BA%E5%88%B6/1-%E7%A7%98%E5%A2%83~2F%E9%81%97%E8%BF%B9%E7%94%9F%E6%88%90');
  });

  it('keeps a Workshop entry embed on its embed path', () => {
    const uuid = '0198c0de-0000-7000-8000-000000000001';
    expect(resolveEmbedModalRoute(`/lore/workshop/${uuid}`)).toEqual({
      href: `/embed/lore/workshop/${uuid}`,
      displayPath: `/embed/lore/workshop/${uuid}`,
    });
    expect(resolveEmbedModalPath(`/characters/workshop/${uuid}`)).toBe(`/embed/characters/workshop/${uuid}`);
  });

  it('maps canonical character paths to embed paths and preserves search params', () => {
    expect(resolveEmbedModalPath(`${characterPath('v52', '林雪')}?portrait=female`))
      .toBe('/embed/v52/characters/%E6%9E%97%E9%9B%AA?portrait=female');
  });

  it('separates the Embed router identity from portrait display state', () => {
    expect(resolveEmbedModalRoute(`${characterPath('v52', '林雪')}?portrait=female`))
      .toEqual({
        href: '/embed/v52/characters/%E6%9E%97%E9%9B%AA',
        displayPath: '/embed/v52/characters/%E6%9E%97%E9%9B%AA?portrait=female',
      });
  });

  it('maps canonical lore paths to embed paths', () => {
    expect(resolveEmbedModalPath(loreEntryPath('v52', loreEntry)))
      .toBe('/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });
});
