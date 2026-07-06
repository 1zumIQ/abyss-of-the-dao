import { characterPath } from '../domain/characterRoute';
import { loreEntryPath } from '../domain/loreRoute';
import { embedCharacterPath, embedLoreEntryPath, resolveEmbedModalPath } from './embedModalRoutes';

const loreEntry = {
  id: 10,
  category: '境界体系' as const,
  title: '境界',
};

describe('embed modal route helpers', () => {
  it('builds embed character and lore URLs', () => {
    expect(embedCharacterPath('v52', '林雪')).toBe('/embed/v52/characters/%E6%9E%97%E9%9B%AA');
    expect(embedLoreEntryPath('v52', loreEntry)).toBe('/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });

  it('maps canonical character paths to embed paths and preserves search params', () => {
    expect(resolveEmbedModalPath(`${characterPath('v52', '林雪')}?portrait=female`))
      .toBe('/embed/v52/characters/%E6%9E%97%E9%9B%AA?portrait=female');
  });

  it('maps canonical lore paths to embed paths', () => {
    expect(resolveEmbedModalPath(loreEntryPath('v52', loreEntry)))
      .toBe('/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });
});
