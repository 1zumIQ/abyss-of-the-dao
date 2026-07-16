import type { MetadataRoute } from 'next';
import { resolveMetadataBaseUrl } from '@/modules/catalog/publishing/server';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = resolveMetadataBaseUrl().origin;

  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: '/api/',
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
