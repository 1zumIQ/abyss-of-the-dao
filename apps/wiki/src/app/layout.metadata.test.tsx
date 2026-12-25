// @vitest-environment node

import { WIKI_SITE_NAME } from '@/platform/publishing/metadata';
import { messages as routeCopy } from '@/app/composition/route-messages';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { resolveMetadataBaseUrl } from '@/platform/publishing/server/site-url';

import { generateMetadata as generateEmbedMetadata } from './(embed)/[locale]/embed/layout';
import { generateMetadata } from './[locale]/layout';

it.each(['en', 'zh'])('gives %s Wiki documents a same-origin policy for native login forms', async (locale) => {
  const metadata = await generateMetadata({ params: Promise.resolve({ locale }) });
  expect(metadata.referrer).toBe('same-origin');
});

it('describes an embed as its own document that search results leave out', async () => {
  const params = { params: Promise.resolve({ locale: 'en' }) };
  expect(await generateEmbedMetadata(params)).toEqual({ ...await generateMetadata(params), robots: { index: false } });
});

it('localizes the root description without changing the site identity', async () => {
  const english = await generateMetadata({ params: Promise.resolve({ locale: 'en' }) });
  const chinese = await generateMetadata({ params: Promise.resolve({ locale: 'zh' }) });

  expect(english.description).toContain(routeCopy.en.siteDescription);
  expect(chinese.description).toContain(routeCopy.zh.siteDescription);
  expect(chinese.title).toBe(english.title);
  expect(chinese.metadataBase).toEqual(english.metadataBase);
});

it('uses the shared metadata base and the generated favicon assets', async () => {
  const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'en' }) });

  expect(metadata.metadataBase).toEqual(resolveMetadataBaseUrl());
  expect(metadata.title).toBe(WIKI_SITE_NAME);
  expect(metadata.icons).toMatchObject({
    icon: '/favicon.ico',
    apple: '/apple-touch-icon.png',
  });
  expect(existsSync(join(resolve(import.meta.dirname, '../..'), 'public/favicon.ico'))).toBe(true);
});

it.each([
  ['en', 'en_US', ['zh_CN']],
  ['zh', 'zh_CN', ['en_US']],
])('describes %s documents to Open Graph without an address every page would inherit', async (locale, ogLocale, alternateLocale) => {
  const metadata = await generateMetadata({ params: Promise.resolve({ locale }) });

  expect(metadata.openGraph).toEqual({ siteName: WIKI_SITE_NAME, locale: ogLocale, alternateLocale });
  expect(metadata.alternates).toBeUndefined();
});
