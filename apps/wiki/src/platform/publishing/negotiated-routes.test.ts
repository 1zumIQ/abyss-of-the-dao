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

  it('maps negotiated Workshop detail paths beside the builtin ones', () => {
    const uuid = '0198c0de-0000-7000-8000-000000000001';
    expect(negotiatedMarkdownPath(`/characters/workshop/${uuid}`, true, true))
      .toBe(`/md/negotiated/characters/workshop/${uuid}`);
    expect(negotiatedMarkdownPath(`/lore/workshop/${uuid}`, true, true)).toBe(`/md/negotiated/lore/workshop/${uuid}`);
    expect(negotiatedMarkdownPath(`/lore/workshop/${uuid}`, false, true)).toBeUndefined();
    for (const path of [
      '/packages/dlc%3Adaoyuan.template_character',
      '/packages/dlc%3Adaoyuan.template_character/lore',
      `/characters/workshop/${uuid}/extra`,
      '/characters/workshop',
      `/workshop/characters/${uuid}`,
    ]) expect(isMarkdownNegotiatedPath(path)).toBe(false);
  });
});
