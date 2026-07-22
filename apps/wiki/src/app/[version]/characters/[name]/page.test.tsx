import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { metadata, resolveMetadataBaseUrl } from '../../../layout';
import CharacterPage, { generateMetadata, generateStaticParams } from './page';

const redirectMock = vi.hoisted(() => vi.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
}));

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

vi.mock('next/navigation', () => ({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
  useParams: vi.fn(() => ({})),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

vi.mock('next/font/google', () => ({
  Noto_Sans_SC: () => ({
    className: 'font-sans',
    style: { fontFamily: 'sans-serif' },
    variable: '--font-sans',
  }),
  Noto_Serif_SC: () => ({
    className: 'font-serif',
    style: { fontFamily: 'serif' },
    variable: '--font-serif',
  }),
}));

const root = resolve(import.meta.dirname, '../../../../..');

describe('character detail route', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('generates static params for canonical character names only', async () => {
    const params = await generateStaticParams();

    expect(params).toContainEqual({ version: 'v51', name: '林若悠' });
    expect(params).not.toContainEqual({ version: 'v51', name: '玉灵宫圣女' });
  });

  it('keeps alias routes out of static generation', () => {
    const source = readFileSync(join(root, 'src/app/[version]/characters/[name]/page.tsx'), 'utf8');

    expect(source).not.toContain('dynamicParams = false');
    expect(source).not.toContain('includeAliases: true');
  });

  it('composes Vercel observability once from the root layout', () => {
    const rootLayoutSource = readFileSync(join(root, 'src/app/layout.tsx'), 'utf8');
    const analyticsCompositionSource = readFileSync(
      join(root, 'src/app/composition/WikiAnalytics.tsx'),
      'utf8',
    );
    const pageSources = [
      'src/app/[version]/(gallery)/page.tsx',
      'src/app/share/share-page.tsx',
      'src/app/[version]/characters/[name]/page.tsx',
    ].map((path) => readFileSync(join(root, path), 'utf8'));

    expect(rootLayoutSource).toContain("from './composition/WikiAnalytics'");
    expect(rootLayoutSource).toContain("from '@vercel/speed-insights/next'");
    expect(rootLayoutSource).toContain('<SpeedInsights />');
    expect(rootLayoutSource).toContain('<WikiAnalytics />');
    expect(analyticsCompositionSource).toContain("from '@vercel/analytics/next'");
    expect(analyticsCompositionSource).toContain('<Analytics beforeSend={beforeSend} />');
    expect(pageSources.join('\n')).not.toContain('@vercel/analytics');
    expect(pageSources.join('\n')).not.toContain('@vercel/speed-insights');
  });

  it('renders a canonical character route as a standalone detail page', async () => {
    render(await CharacterPage({ params: Promise.resolve({ version: 'v51', name: '林若悠' }) }));

    expect(await screen.findByRole('heading', { name: '林若悠', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: '详情版本' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '乔梦玉' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '顾长枫' })).toHaveAttribute(
      'href',
      '/v51/characters/%E9%A1%BE%E9%95%BF%E6%9E%AB',
    );
  });

  it('redirects aliases to canonical character URLs', async () => {
    await expect(CharacterPage({ params: Promise.resolve({ version: 'v51', name: '玉灵宫圣女' }) })).rejects.toThrow(
      'NEXT_REDIRECT:/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    );
  });

  it('returns not found for invalid versions or missing characters', async () => {
    await expect(CharacterPage({ params: Promise.resolve({ version: 'latest', name: '林若悠' }) })).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(CharacterPage({ params: Promise.resolve({ version: 'v51', name: '不存在的人物' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('generates metadata for canonical character pages', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v51', name: '林若悠' }) });

    expect(metadata.title).toBe('林若悠 - 5.1 - 《道渊》人物小全');
    expect(metadata.alternates?.canonical).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.alternates?.types).toEqual({
      'text/markdown': 'https://test-daoyuan.vercel.app/md/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
    expect(metadata.openGraph?.url).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.openGraph?.images).toEqual([
      {
        url: '/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v51',
        width: 1200,
        height: 630,
        alt: '林若悠 - 《道渊》人物小全',
      },
    ]);
  });

  it('omits the Markdown alternate while preserving canonical HTML metadata when disabled', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');
    vi.stubEnv('DAOYUAN_ENABLE_AGENT_FRIENDLY', 'false');

    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v51', name: '林若悠' }) });

    expect(metadata.alternates?.canonical).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.alternates?.types).toBeUndefined();
    expect(metadata.openGraph?.url).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  it('canonicalizes alias metadata URLs without exposing alias paths', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v51', name: '玉灵宫圣女' }) });

    expect(metadata.alternates?.canonical).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.alternates?.types).toEqual({
      'text/markdown': 'https://test-daoyuan.vercel.app/md/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
    expect(metadata.openGraph?.url).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.openGraph?.images).toEqual([
      expect.objectContaining({
        url: '/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v51',
        alt: '林若悠 - 《道渊》人物小全',
      }),
    ]);
  });

  it('uses the metadata base helper for root metadata', () => {
    expect(metadata.metadataBase).toEqual(resolveMetadataBaseUrl());
  });

  it('uses the generated ico favicon asset in root metadata', () => {
    expect(metadata.icons).toMatchObject({
      icon: '/favicon.ico',
      apple: '/apple-touch-icon.png',
    });
    expect(existsSync(join(root, 'public/favicon.ico'))).toBe(true);
  });

  it('falls back to the stable production origin for metadata', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    vi.stubEnv('VERCEL_ENV', '');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', '');
    vi.stubEnv('VERCEL_BRANCH_URL', '');
    vi.stubEnv('VERCEL_URL', '');

    expect(resolveMetadataBaseUrl()).toEqual(new URL('https://daoyuan.vercel.app'));
  });

  it('uses an explicit public site URL for metadata', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://dao.example.com');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('VERCEL_BRANCH_URL', 'branch.example.vercel.app');

    expect(resolveMetadataBaseUrl()).toEqual(new URL('https://dao.example.com'));
  });

  it('prefers branch preview URLs for metadata in preview deployments', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'production.example.com');
    vi.stubEnv('VERCEL_BRANCH_URL', 'branch.example.vercel.app');
    vi.stubEnv('VERCEL_URL', 'deployment.example.vercel.app');

    expect(resolveMetadataBaseUrl()).toEqual(new URL('https://branch.example.vercel.app'));
  });

  it('ignores unique deployment URLs when a stable preview URL is unavailable', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'production.example.com');
    vi.stubEnv('VERCEL_BRANCH_URL', '');
    vi.stubEnv('VERCEL_URL', 'deployment.example.vercel.app');

    expect(resolveMetadataBaseUrl()).toEqual(new URL('https://production.example.com'));
  });

  it('prefers production URLs for metadata in production deployments', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'production.example.com');
    vi.stubEnv('VERCEL_BRANCH_URL', 'branch.example.vercel.app');
    vi.stubEnv('VERCEL_URL', 'deployment.example.vercel.app');

    expect(resolveMetadataBaseUrl()).toEqual(new URL('https://production.example.com'));
  });

  it('ignores unique deployment URLs when a stable production URL is unavailable', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', '');
    vi.stubEnv('VERCEL_URL', 'deployment.example.vercel.app');

    expect(resolveMetadataBaseUrl()).toEqual(new URL('https://daoyuan.vercel.app'));
  });
});
