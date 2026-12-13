import { describe, expect, it } from 'vitest';
import {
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
});
