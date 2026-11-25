import { describe, expect, it } from 'vitest';
import { markdownTermMatching, type MarkdownTermMatchingInput } from './markdown-term-matching';

function input(overrides: Partial<MarkdownTermMatchingInput> = {}): MarkdownTermMatchingInput {
  return {
    locale: 'en',
    linkCharacters: true,
    characterNames: [],
    characterLinks: [{ terms: ['林青'], href: '/v52/characters/林青' }],
    loreLinks: [{ terms: ['玉灵宫'], href: '/v52/lore/玉灵宫' }],
    excludeNames: [],
    excludeLoreTerms: [],
    ...overrides,
  };
}

describe('markdownTermMatching', () => {
  it('reuses the built matcher for the same term inputs', () => {
    const shared = input();
    const first = markdownTermMatching(shared);

    expect(markdownTermMatching({ ...shared })).toBe(first);
    expect(first.matcher?.findMatches('林青入玉灵宫').map((match) => match.text)).toEqual(['林青', '玉灵宫']);
  });

  it('builds again when an input array or the locale changes', () => {
    const shared = input();
    const first = markdownTermMatching(shared);

    expect(markdownTermMatching({ ...shared, locale: 'zh' })).not.toBe(first);
    const excluded = markdownTermMatching({ ...shared, excludeLoreTerms: ['玉灵宫'] });
    expect(excluded).not.toBe(first);
    expect(excluded.matcher?.findMatches('林青入玉灵宫').map((match) => match.text)).toEqual(['林青']);
  });

  it('has no matcher without candidates', () => {
    expect(markdownTermMatching(input({ characterLinks: undefined, loreLinks: undefined })).matcher).toBeNull();
  });
});
