import { stubEnv, unstubAllEnvs } from '#test/helpers';
import sitemap from './sitemap';
import robots from './robots';

describe('Sitemap & Robots routing files', () => {
  afterEach(() => {
    unstubAllEnvs();
  });

  describe('sitemap', () => {
    it('generates a valid sitemap referencing homepage, versions, and characters', async () => {
      stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

      const result = await sitemap();

      // Check homepage
      expect(result).toContainEqual({
        url: 'https://test-daoyuan.vercel.app/',
        lastModified: expect.any(Date),
        changeFrequency: 'daily',
        priority: 1.0,
      });

      // Check version pages
      expect(result).toContainEqual({
        url: 'https://test-daoyuan.vercel.app/v49',
        lastModified: expect.any(Date),
        changeFrequency: 'weekly',
        priority: 0.8,
      });
      expect(result).toContainEqual({
        url: 'https://test-daoyuan.vercel.app/v50',
        lastModified: expect.any(Date),
        changeFrequency: 'weekly',
        priority: 0.8,
      });
      expect(result).toContainEqual({
        url: 'https://test-daoyuan.vercel.app/v51',
        lastModified: expect.any(Date),
        changeFrequency: 'weekly',
        priority: 0.8,
      });

      // Check character pages (at least one)
      const characterUrlEntry = result.find(entry => entry.url.includes('/characters/'));
      expect(characterUrlEntry).toBeDefined();
      expect(characterUrlEntry).toEqual({
        url: expect.stringMatching(/^https:\/\/test-daoyuan\.vercel\.app\/v\d{2}\/characters\//),
        lastModified: expect.any(Date),
        changeFrequency: 'monthly',
        priority: 0.6,
      });

      expect(result).toContainEqual({
        url: 'https://test-daoyuan.vercel.app/v51/lore',
        lastModified: expect.any(Date),
        changeFrequency: 'weekly',
        priority: 0.7,
      });
      expect(result).toContainEqual({
        url: 'https://test-daoyuan.vercel.app/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB',
        lastModified: expect.any(Date),
        changeFrequency: 'monthly',
        priority: 0.55,
      });
      expect(result).toContainEqual({
        url: 'https://test-daoyuan.vercel.app/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
        lastModified: expect.any(Date),
        changeFrequency: 'monthly',
        priority: 0.5,
      });

      // Assert total count makes sense (should have homepage, 3 versions, and lots of characters)
      expect(result.length).toBeGreaterThan(100);
    });
  });

  describe('robots', () => {
    it('generates correct robots.txt rules pointing to sitemap', () => {
      stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

      const result = robots();

      expect(result).toEqual({
        rules: {
          userAgent: '*',
          allow: '/',
          disallow: '/api/',
        },
        sitemap: 'https://test-daoyuan.vercel.app/sitemap.xml',
      });
    });
  });
});
