import { describe, expect, it } from 'vitest';
import {
  EMBED_THEME_QUERY_KEY,
  parseEmbedTheme,
  withEmbedThemeQuery,
} from './embed-theme';

describe('parseEmbedTheme', () => {
  it('accepts only the whitelisted modes', () => {
    expect(parseEmbedTheme('light')).toBe('light');
    expect(parseEmbedTheme('dark')).toBe('dark');
  });

  it('fails closed on unknown, missing, and empty values', () => {
    expect(parseEmbedTheme('sepia')).toBeUndefined();
    expect(parseEmbedTheme(undefined)).toBeUndefined();
    expect(parseEmbedTheme(null)).toBeUndefined();
    expect(parseEmbedTheme('')).toBeUndefined();
  });
});

describe('withEmbedThemeQuery', () => {
  it('appends the theme query to a plain embed path', () => {
    expect(withEmbedThemeQuery('https://wiki.example/embed/v52/characters/linxue', 'light'))
      .toBe('https://wiki.example/embed/v52/characters/linxue?theme=light');
  });

  it('preserves an existing query and a trailing hash', () => {
    expect(
      withEmbedThemeQuery(
        'https://wiki.example/embed/v52/characters/linxue?portrait=female#channel=c1',
        'dark',
      ),
    ).toBe('https://wiki.example/embed/v52/characters/linxue?portrait=female&theme=dark#channel=c1');
  });

  it('overrides a previously embedded theme param', () => {
    expect(
      withEmbedThemeQuery('https://wiki.example/embed/applause?theme=light', 'dark'),
    ).toBe('https://wiki.example/embed/applause?theme=dark');
  });

  it('keeps relative URLs relative', () => {
    expect(withEmbedThemeQuery('/embed/v52/characters/linxue', 'light'))
      .toBe(`/embed/v52/characters/linxue?${EMBED_THEME_QUERY_KEY}=light`);
  });
});
