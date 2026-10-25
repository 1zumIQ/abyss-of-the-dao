import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  DAOYUAN_WIKI_LEGAL_DOCUMENT,
  DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE,
} from '@daoyuan/auth/contracts';
import sitemap from './sitemap';
import robots from './robots';
import { GET as getMarkdownSitemap } from './sitemap.md/route';
import { GET as getLlmsTxt } from './llms.txt/route';

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  notFound: () => notFoundMock(),
}); });

const root = resolve(import.meta.dirname, '../..');

describe('Sitemap & Robots routing files', () => {
  afterEach(() => {
    notFoundMock.mockClear();
    vi.unstubAllEnvs();
  });

  describe('sitemap', () => {
    it('generates a valid sitemap referencing homepage, versions, and characters', async () => {
      vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

      const result = await sitemap();

      // Check homepage
      expect(result).toContainEqual({
        url: 'https://test-daoyuan.vercel.app/',
        lastModified: expect.any(Date),
        changeFrequency: 'daily',
        priority: 1.0,
      });
      const legalLastModified = new Date(
        `${DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE}T00:00:00+08:00`,
      );
      expect(result).toContainEqual({
        url: `https://test-daoyuan.vercel.app${DAOYUAN_WIKI_LEGAL_DOCUMENT.href}`,
        lastModified: legalLastModified,
        changeFrequency: 'yearly',
        priority: 0.3,
      });
      expect(result.map(entry => entry.url)).not.toContain(
        'https://test-daoyuan.vercel.app/legal/terms',
      );
      expect(result.map(entry => entry.url)).not.toContain(
        'https://test-daoyuan.vercel.app/legal/privacy',
      );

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
      expect(result).toContainEqual({
        url: 'https://test-daoyuan.vercel.app/v52/lore/%E5%85%B6%E5%AE%83%E5%BA%95%E5%B1%82%E6%9C%BA%E5%88%B6/1-%E7%A7%98%E5%A2%83~2F%E9%81%97%E8%BF%B9%E7%94%9F%E6%88%90',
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
      vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

      const result = robots();

      expect(result).toEqual({
        rules: {
          userAgent: '*',
          allow: ['/', '/api/og'],
          disallow: '/api/',
        },
        sitemap: 'https://test-daoyuan.vercel.app/sitemap.xml',
      });
      expect(JSON.stringify(result)).not.toContain('/sitemap.md');
      expect(JSON.stringify(result)).not.toContain('/md/');
    });
  });

  describe('agent discovery routes', () => {
    it('serves a Markdown sitemap with canonical public detail links only', async () => {
      vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

      const response = await getMarkdownSitemap();
      const body = await response.text();

      expect(response.headers.get('content-type')).toContain('text/markdown; charset=utf-8');
      expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
      expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('public, s-maxage=3600');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(body).toContain('# Daoyuan Markdown Sitemap');
      expect(body.indexOf('## v52')).toBeLessThan(body.indexOf('## v51'));
      expect(body).toContain('[林若悠](https://test-daoyuan.vercel.app/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0)');
      expect(body).toContain('[境界](https://test-daoyuan.vercel.app/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C)');
      expect(body).not.toContain('https://test-daoyuan.vercel.app/md/');
    });

    it('serves llms.txt with concise absolute discovery links', async () => {
      vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

      const response = await getLlmsTxt();
      const body = await response.text();

      expect(response.headers.get('content-type')).toContain('text/plain; charset=utf-8');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(body).toContain('# Daoyuan Wiki');
      expect(body).toContain('[Markdown sitemap](https://test-daoyuan.vercel.app/sitemap.md)');
      expect(body).toContain('[XML sitemap](https://test-daoyuan.vercel.app/sitemap.xml)');
      expect(body).toContain('Accept: text/markdown');
      expect(body).not.toContain('llms-full');
    });

    it('returns not found for both discovery routes when agent-friendly output is disabled', async () => {
      vi.stubEnv('DAOYUAN_ENABLE_AGENT_FRIENDLY', 'false');

      await expect(getMarkdownSitemap()).rejects.toThrow('NEXT_NOT_FOUND');
      await expect(getLlmsTxt()).rejects.toThrow('NEXT_NOT_FOUND');
      expect(notFoundMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('Next config agent routing', () => {
    it('leaves Cloudflare Vary to the proxy and defines one Vercel transform per route', async () => {
      vi.stubEnv('DAOYUAN_ENABLE_AGENT_FRIENDLY', 'true');
      vi.stubEnv('DAOYUAN_WIKI_PLATFORM_PROVIDER', 'cloudflare');
      const configUrl = pathToFileURL(join(root, 'next.config.mjs'));
      configUrl.searchParams.set('agent-routing-test', String(Date.now()));
      const configModule = await import(configUrl.href) as {
        default: {
          headers(): Promise<readonly {
            source: string;
            headers: readonly { key: string; value: string }[];
          }[]>;
        };
      };
      const headers = await configModule.default.headers();
      const vercelConfig = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
      const cloudflareVaryRules = headers.filter(
        ({ headers: ruleHeaders }) => ruleHeaders.some(
          ({ key, value }) => key === 'Vary' && value === 'Accept',
        ),
      );

      expect(cloudflareVaryRules).toEqual([]);
      expect(vercelConfig.routes).toEqual([
        {
          src: '/',
          transforms: [
            {
              type: 'response.headers',
              op: 'append',
              target: { key: 'Vary' },
              args: 'Accept',
            },
          ],
          continue: true,
        },
        {
          src: '/v[0-9]+/characters/[^/]+',
          transforms: [
            {
              type: 'response.headers',
              op: 'append',
              target: { key: 'Vary' },
              args: 'Accept',
            },
          ],
          continue: true,
        },
        {
          src: '/v[0-9]+/lore/[^/]+/[^/]+',
          transforms: [
            {
              type: 'response.headers',
              op: 'append',
              target: { key: 'Vary' },
              args: 'Accept',
            },
          ],
          continue: true,
        },
      ]);
    });
  });
});
