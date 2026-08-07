import { describe, expect, it } from 'vitest';

import { ogFontUrl, parseFontOriginConfig } from './config';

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

  it('requires a valid font origin for deployed environments', () => {
    expect(parseFontOriginConfig({
      DAOYUAN_ENVIRONMENT: 'production',
    }, 'DAOYUAN_FONT_ORIGIN').invalidVariables).toEqual([
      'DAOYUAN_FONT_ORIGIN',
    ]);
    expect(parseFontOriginConfig({
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_FONT_ORIGIN: 'https://fonts.example',
    }, 'DAOYUAN_FONT_ORIGIN').invalidVariables).toEqual([]);
    expect(parseFontOriginConfig({
      VERCEL_ENV: 'production',
      NEXT_PUBLIC_FONT_CDN_BASE_URL: 'https://legacy-fonts.example',
    }, 'NEXT_PUBLIC_FONT_CDN_BASE_URL').origin).toBe(
      'https://legacy-fonts.example',
    );
  });
});
