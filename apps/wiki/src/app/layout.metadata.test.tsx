// @vitest-environment node

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { resolveMetadataBaseUrl } from '@/modules/catalog/publishing/server/site-url';

vi.mock('next/font/google', () => ({
  Noto_Sans_SC: () => ({ variable: '--font-sans' }),
  Noto_Serif_SC: () => ({ variable: '--font-serif' }),
}));

import { generateMetadata } from './[locale]/layout';

it.each(['en', 'zh'])('gives %s Wiki documents a same-origin policy for native login forms', async (locale) => {
  const metadata = await generateMetadata({ params: Promise.resolve({ locale }) });
  expect(metadata.referrer).toBe('same-origin');
});

it('localizes the root description without changing the site identity', async () => {
  const english = await generateMetadata({ params: Promise.resolve({ locale: 'en' }) });
  const chinese = await generateMetadata({ params: Promise.resolve({ locale: 'zh' }) });

  expect(english.description).toContain('Explore Daoyuan');
  expect(chinese.description).toContain('浏览《道渊》');
  expect(chinese.title).toBe(english.title);
  expect(chinese.metadataBase).toEqual(english.metadataBase);
});

it('uses the shared metadata base and the generated favicon assets', async () => {
  const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'en' }) });

  expect(metadata.metadataBase).toEqual(resolveMetadataBaseUrl());
  expect(metadata.title).toBe('Daoyuan WIKI');
  expect(metadata.icons).toMatchObject({
    icon: '/favicon.ico',
    apple: '/apple-touch-icon.png',
  });
  expect(existsSync(join(resolve(import.meta.dirname, '../..'), 'public/favicon.ico'))).toBe(true);
});
