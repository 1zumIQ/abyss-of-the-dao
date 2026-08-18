import { describe, expect, it } from 'vitest';
import { negotiatedMarkdownPath } from '@/modules/catalog/publishing/server/agent-markdown-paths';

describe('Wiki proxy Markdown negotiation policy', () => {
  it('rewrites the root Markdown representation to llms.txt', () => {
    expect(negotiatedMarkdownPath('/', true, true)).toBe('/llms.txt');
  });

  it('rewrites an accepted Markdown representation', () => {
    expect(negotiatedMarkdownPath(
      '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      true,
      true,
    )).toBe('/md/negotiated/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  it('keeps the public route when Markdown negotiation is not enabled or accepted', () => {
    expect(negotiatedMarkdownPath('/', true, false)).toBeUndefined();
    expect(negotiatedMarkdownPath(
      '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      false,
      true,
    )).toBeUndefined();
    expect(negotiatedMarkdownPath('/', false, true)).toBeUndefined();
  });
});
