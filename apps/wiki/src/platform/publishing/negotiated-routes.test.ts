import { describe, expect, it } from 'vitest';
import { isMarkdownNegotiatedPath, negotiatedMarkdownPath } from './negotiated-routes';

describe('Wiki Markdown routes', () => {
  it('maps negotiated detail paths and the home page only when enabled', () => {
    expect(negotiatedMarkdownPath('/', true, true)).toBe('/llms.txt');
    expect(negotiatedMarkdownPath('/v52/characters/苏辰', true, true)).toBe('/md/negotiated/v52/characters/苏辰');
    expect(negotiatedMarkdownPath('/v52/lore/境界/玄仙', true, false)).toBeUndefined();
    expect(negotiatedMarkdownPath('/v52/characters/苏辰', false, true)).toBeUndefined();
    expect(isMarkdownNegotiatedPath('/v52/gallery')).toBe(false);
  });
});
