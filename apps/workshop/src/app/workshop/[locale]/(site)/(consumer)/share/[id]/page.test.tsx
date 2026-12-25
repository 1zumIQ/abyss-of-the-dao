/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LocaleProvider } from '@daoyuan/i18n/react';
import { translate } from '@daoyuan/i18n/core';

import { messages } from '@/app/workshop/_lib/application-messages';

import SharePage, * as shareRoute from './page';

type PageProps = Readonly<{ packageId: string; version?: string; initialCover: { url: string } }>;

const route = vi.hoisted(() => {
  const notFoundError = Object.assign(new Error('Not found'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
  return {
    getShare: vi.fn(),
    loadCover: vi.fn(),
    loadPackage: vi.fn(),
    loadRelease: vi.fn(),
    missing: new Error('Missing public Registry projection'),
    notFoundError,
  };
});

vi.mock('next/navigation', async (original) => ({
  ...await original<typeof import('next/navigation')>(),
  notFound: () => { throw route.notFoundError; },
}));
vi.mock('@/app/workshop/_lib/share-store', () => ({ workshopShareStore: () => ({ get: route.getShare }) }));
vi.mock('@/app/workshop/_lib/public-registry', () => ({
  isPublicRegistryNotFound: (error: unknown) => error === route.missing,
  loadExactPublicPackageRelease: route.loadRelease,
  loadLatestPublicPackage: route.loadPackage,
  loadPublicPackageCover: route.loadCover,
}));
vi.mock('@daoyuan/registry/ui/client/ConsumerPackagePage', () => ({
  ConsumerPackagePage: ({ packageId, initialCover }: PageProps) => <><h1>{packageId}</h1><p>{initialCover.url}</p></>,
}));
vi.mock('@daoyuan/registry/ui/client/ConsumerExactReleasePage', () => ({
  ConsumerExactReleasePage: ({ packageId, version, initialCover }: PageProps) => <><h1>{`${packageId}@${version}`}</h1><p>{initialCover.url}</p></>,
}));

const packageId = 'dlc:daoyuan.snow';
const coverUrl = 'https://content.example/cover.webp';
const message = 'A private word';
const stored = { message, locale: 'en', createdAt: '2026-07-20T00:00:00.000Z' };
const release = { packageId, version: '1.2.0', displayName: 'Snowfield', summary: 'A quiet field of snow.' };
const params = (locale = 'en') => ({ params: Promise.resolve({ locale, id: 'abc_123' }) });

beforeEach(() => {
  vi.stubEnv('PUBLIC_SITE_ORIGIN', 'https://daoyuan.example');
  route.getShare.mockReset();
  route.loadCover.mockReset().mockResolvedValue({ url: coverUrl });
  route.loadPackage.mockReset().mockResolvedValue({ data: { detail: { packageId, latestRelease: release } } });
  route.loadRelease.mockReset().mockResolvedValue({ data: { release } });
  return () => { vi.unstubAllEnvs(); };
});

describe('Workshop share landing', () => {
  it('is rendered for each request and kept out of every index', async () => {
    route.getShare.mockResolvedValue({ kind: 'package', packageId, ...stored });

    expect(shareRoute.dynamic).toBe('force-dynamic');
    const metadata = await shareRoute.generateMetadata(params('zh'));
    expect(metadata).toMatchObject({
      title: 'Snowfield',
      robots: { index: false, follow: false },
      openGraph: { images: [{ url: 'https://daoyuan.example/api/og?share=abc_123&lang=zh' }] },
    });
    // The preview image alone carries the message; the page's own text does not.
    expect(JSON.stringify(metadata)).not.toContain(message);
  });

  it.each([
    [{ kind: 'package', packageId }, packageId],
    [{ kind: 'release', packageId, version: '1.2.0' }, `${packageId}@1.2.0`],
  ])('opens the subject of %o with the sharer’s message', async (subject, heading) => {
    route.getShare.mockResolvedValue({ ...subject, ...stored });
    render(<LocaleProvider initialLocale="en">{await SharePage(params())}</LocaleProvider>);

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    expect(screen.getByText(coverUrl)).toBeInTheDocument();
    expect(route.loadCover).toHaveBeenCalledWith(packageId);
  });

  it('says that an expired share expired, in the page’s language', async () => {
    route.getShare.mockResolvedValue(null);
    render(<LocaleProvider initialLocale="zh">{await SharePage(params('zh'))}</LocaleProvider>);

    expect(screen.getByText(translate(messages, 'zh', 'sharelanding.expiredTitle'))).toBeInTheDocument();
    expect(await shareRoute.generateMetadata(params('zh'))).toMatchObject({
      openGraph: { images: [{ url: 'https://daoyuan.example/api/og?expired=1&lang=zh' }] },
    });
  });

  it.each([
    ['a subject the Wiki lands', { kind: 'wiki-entry', entryKind: 'lore', entryId: 'x' }],
    ['a package the Registry no longer shows', { kind: 'package', packageId }],
  ])('answers 404 for %s', async (_, subject) => {
    route.loadPackage.mockRejectedValue(route.missing);
    route.getShare.mockResolvedValue({ ...subject, ...stored });

    await expect(SharePage(params())).rejects.toBe(route.notFoundError);
    await expect(shareRoute.generateMetadata(params())).rejects.toBe(route.notFoundError);
  });
});
