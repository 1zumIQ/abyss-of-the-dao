import { describe, expect, it } from 'vitest';
import {
  acceptsAgentMarkdown,
  isMarkdownNegotiatedPath,
  negotiatedMarkdownPath,
} from '@daoyuan/publishing/negotiation';

describe('agent Markdown negotiation', () => {
  it.each([
    ['text/markdown', true],
    ['text/html, TEXT/MARKDOWN; q=0.5', true],
    ['text/markdown;q=0, text/html', false],
    ['text/markdown; q=0.000, text/html', false],
    ['text/html', false],
    ['*/*', false],
  ])('negotiates the Markdown media type from %s', (accept, expected) => {
    expect(acceptsAgentMarkdown(accept)).toBe(expected);
  });

  it('maps negotiated detail paths and the home page only when enabled', () => {
    expect(negotiatedMarkdownPath('/', true, true)).toBe('/llms.txt');
    expect(negotiatedMarkdownPath('/v52/characters/苏辰', true, true)).toBe('/md/negotiated/v52/characters/苏辰');
    expect(negotiatedMarkdownPath('/v52/lore/境界/玄仙', true, false)).toBeUndefined();
    expect(negotiatedMarkdownPath('/v52/characters/苏辰', false, true)).toBeUndefined();
    expect(isMarkdownNegotiatedPath('/v52/gallery')).toBe(false);
  });
});
