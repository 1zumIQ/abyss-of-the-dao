import type { MetadataRoute } from 'next';
import { resolveMetadataBaseUrl } from '../config/site';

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
