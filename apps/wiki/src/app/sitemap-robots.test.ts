import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  DAOYUAN_WIKI_LEGAL_DOCUMENT,
  DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE,
} from '@daoyuan/auth/contracts';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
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
    const SITE = 'https://test-daoyuan.vercel.app';
    /** Every language address of a page, as each of its sitemap entries names them. */
    const languagesOf = (path: string) => ({
      en: `${SITE}${path}`,
      zh: `${SITE}/zh${path}`,
      'x-default': `${SITE}${path}`,
    });

    it('lists each page in English and Chinese, both naming every language address', async () => {
      vi.stubEnv('NEXT_PUBLIC_SITE_URL', SITE);
      const path = `/v51/characters/${encodeURIComponent('林若悠')}`;

      const result = await sitemap();

      const lastModified = result.find(({ url }) => url === `${SITE}/v51`)!.lastModified;
      for (const url of [`${SITE}${path}`, `${SITE}/zh${path}`]) {
        expect(result).toContainEqual({
          url,
          lastModified,
          changeFrequency: 'monthly',
          priority: 0.6,
          alternates: { languages: languagesOf(path) },
        });
      }
    });

    it('lists the legal document, versions, Fortunes and Lore but not the redirecting root', async () => {
      vi.stubEnv('NEXT_PUBLIC_SITE_URL', SITE);

      const result = await sitemap();
      const urls = result.map(({ url }) => url);

      expect(urls).not.toContain(`${SITE}/`);
      expect(urls).not.toContain(`${SITE}/zh`);
      expect(result).toContainEqual({
        url: `${SITE}/zh${DAOYUAN_WIKI_LEGAL_DOCUMENT.href}`,
        lastModified: new Date(`${DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE}T00:00:00+08:00`),
        changeFrequency: 'yearly',
        priority: 0.3,
        alternates: { languages: languagesOf(DAOYUAN_WIKI_LEGAL_DOCUMENT.href) },
      });
      expect(urls).not.toContain(`${SITE}/legal/terms`);
      expect(urls).not.toContain(`${SITE}/legal/privacy`);
      for (const version of PUBLISHED_VERSION_KEYS) {
        expect(result).toContainEqual(expect.objectContaining({
          url: `${SITE}/${version}`,
          changeFrequency: 'weekly',
          priority: 0.8,
          alternates: { languages: languagesOf(`/${version}`) },
        }));
        expect(urls).toEqual(expect.arrayContaining([
          `${SITE}/${version}/fortunes`,
          `${SITE}/zh/${version}/fortunes`,
        ]));
      }
      expect(urls).toEqual(expect.arrayContaining([
        `${SITE}/v51/lore`,
        `${SITE}/zh/v51/lore`,
        `${SITE}/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB`,
        `${SITE}/zh/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C`,
        `${SITE}/v52/lore/%E5%85%B6%E5%AE%83%E5%BA%95%E5%B1%82%E6%9C%BA%E5%88%B6/1-%E7%A7%98%E5%A2%83~2F%E9%81%97%E8%BF%B9%E7%94%9F%E6%88%90`,
      ]));
    });

    it('lists each canonical character once per language and no alias', async () => {
      vi.stubEnv('NEXT_PUBLIC_SITE_URL', SITE);

      const result = await sitemap();

      const urls = result.map(({ url }) => url);
      const englishCharacterPaths = urls
        .filter((url) => url.includes('/characters/') && !url.startsWith(`${SITE}/zh/`))
        .map((url) => decodeURIComponent(new URL(url).pathname));
      expect(new Set(urls).size).toBe(urls.length);
      expect(new Set(englishCharacterPaths.map((path) => path.split('/')[1]))).toEqual(new Set(PUBLISHED_VERSION_KEYS));
      expect(englishCharacterPaths).not.toContain('/v51/characters/玉灵宫圣女');
      expect(urls.filter((url) => url.startsWith(`${SITE}/zh/`))).toHaveLength(urls.length / 2);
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
          disallow: ['/api/', '/modal/', '/zh/modal/'],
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
