import type { MetadataRoute } from 'next';
import { resolveMetadataBaseUrl } from '@/modules/catalog/publishing/server/site-url';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = resolveMetadataBaseUrl().origin;

  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/api/og'],
      disallow: '/api/',
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
