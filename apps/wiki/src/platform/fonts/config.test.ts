import { describe, expect, it } from 'vitest';

import { ogFontUrl } from './config';

describe('Wiki font origin config', () => {
  it('serves bundled OG fonts from the configured origin under /fonts/', () => {
    expect(ogFontUrl('https://fonts.example', 400)).toBe(
      'https://fonts.example/fonts/noto-sans-sc-chinese-simplified-400-normal.woff',
    );
    expect(ogFontUrl('https://fonts.example', 700)).toBe(
      'https://fonts.example/fonts/noto-sans-sc-chinese-simplified-700-normal.woff',
    );
    expect(ogFontUrl('https://fonts.example', 900)).toBe(
      'https://fonts.example/fonts/noto-sans-sc-chinese-simplified-900-normal.woff',
    );
  });
});
