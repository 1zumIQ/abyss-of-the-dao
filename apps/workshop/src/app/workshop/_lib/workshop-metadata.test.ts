// @vitest-environment jsdom

import { renderMetadataToHtml, resolveModuleMetadata } from 'vinext/shims/metadata';
import { describe, expect, it } from 'vitest';

import {
  createWorkshopPageMetadata,
  createWorkshopRootMetadata,
  isWorkshopIndexable,
  resolveWorkshopPublicOrigin,
} from './workshop-metadata';

describe('Workshop public metadata policy', () => {
  it('gives embedded and independent documents a same-origin policy for native login forms', () => {
    expect(createWorkshopRootMetadata({ runtimeEnvironment: 'preview' }).referrer)
      .toBe('same-origin');
  });

  it('indexes only a production deployment with a canonical HTTPS Wiki origin', () => {
    expect(isWorkshopIndexable({
      publicSiteOrigin: 'https://daoyuan.example',
      runtimeEnvironment: 'production',
    })).toBe(true);
    expect(isWorkshopIndexable({
      publicSiteOrigin: 'https://daoyuan.example',
      runtimeEnvironment: 'preview',
    })).toBe(false);
    expect(isWorkshopIndexable({ runtimeEnvironment: 'production' })).toBe(false);
  });

  it('rejects non-canonical and unsafe metadata origins', () => {
    expect(resolveWorkshopPublicOrigin('http://daoyuan.example')).toBeUndefined();
    expect(resolveWorkshopPublicOrigin('https://daoyuan.example/')).toBeUndefined();
    expect(resolveWorkshopPublicOrigin(' https://daoyuan.example')).toBeUndefined();
    expect(resolveWorkshopPublicOrigin('https://daoyuan.example/workshop')).toBeUndefined();
    expect(resolveWorkshopPublicOrigin('https://user@daoyuan.example')).toBeUndefined();
    expect(resolveWorkshopPublicOrigin('not a URL')).toBeUndefined();
  });

  it('keeps Preview metadata noindex even when it has a canonical user origin', () => {
    expect(createWorkshopRootMetadata({
      publicSiteOrigin: 'https://preview.daoyuan.example',
      runtimeEnvironment: 'preview',
    }).robots).toEqual({ index: false, follow: false, noarchive: true });
  });

  it.each([
    ['en', 'https://daoyuan.example/workshop/packages/mod%3Ax'],
    ['zh', 'https://daoyuan.example/workshop/zh/packages/mod%3Ax'],
  ] as const)('renders the %s package canonical and its distinct language links', async (locale, canonical) => {
    const metadata = createWorkshopPageMetadata(
      { publicSiteOrigin: 'https://daoyuan.example', runtimeEnvironment: 'production' },
      '/workshop/packages/mod%3Ax',
      locale,
      { title: 'Package', description: 'Summary' },
    );
    // vinext resolves each URL against metadataBase when it resolves the metadata, as Next.js does.
    const html = renderMetadataToHtml((await resolveModuleMetadata({ metadata })) ?? {});
    const page = new DOMParser().parseFromString(html, 'text/html');
    const alternates = Array.from(page.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]'));

    expect(page.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(canonical);
    expect(Object.fromEntries(alternates.map((link) => [link.hreflang, link.getAttribute('href')]))).toEqual({
      en: 'https://daoyuan.example/workshop/packages/mod%3Ax',
      zh: 'https://daoyuan.example/workshop/zh/packages/mod%3Ax',
      'x-default': 'https://daoyuan.example/workshop/packages/mod%3Ax',
    });
    expect(page.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(canonical);
  });

  it('names no page address without a canonical public origin', () => {
    const metadata = createWorkshopPageMetadata({ runtimeEnvironment: 'preview' }, '/workshop', 'zh', { title: 'Directory' });

    expect(metadata.alternates).toBeUndefined();
    expect(metadata.openGraph).not.toHaveProperty('url');
  });

  it.each([
    ['en', 'en_US', ['zh_CN']],
    ['zh', 'zh_CN', ['en_US']],
  ] as const)('describes the %s Workshop to Open Graph in its locale', (locale, ogLocale, alternateLocale) => {
    expect(createWorkshopRootMetadata({ runtimeEnvironment: 'preview' }, locale).openGraph)
      .toMatchObject({ locale: ogLocale, alternateLocale });
  });
});
