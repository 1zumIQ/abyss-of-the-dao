import type { MetadataRoute } from 'next';
import { SUPPORTED_LOCALES } from '@daoyuan/i18n/core';
import { localizedPathname } from '@daoyuan/i18n/routing';
import { SHARE_OG_IMAGE_PATH } from '@daoyuan/sharing/domain';
import { resolveMetadataBaseUrl } from '@/platform/publishing/server/site-url';

// The `/modal/**` RSC transport answers no document; the canonical pages carry
// its content in every locale. Embeds stay crawlable so their `noindex` is read.
const UNLISTED_PAGE_PATHS = ['/modal/'].flatMap((pathname) => (
  SUPPORTED_LOCALES.map((locale) => localizedPathname(pathname, locale))
));

export default function robots(): MetadataRoute.Robots {
  const baseUrl = resolveMetadataBaseUrl().origin;

  return {
    rules: {
      userAgent: '*',
      allow: ['/', SHARE_OG_IMAGE_PATH],
      disallow: ['/api/', ...new Set(UNLISTED_PAGE_PATHS)],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
