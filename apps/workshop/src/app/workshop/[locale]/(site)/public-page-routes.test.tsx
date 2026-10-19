import { beforeEach, describe, expect, it, vi } from 'vitest';

import WorkshopDirectoryPage, * as workshopDirectoryRoute from './(consumer)/page';
import { WorkshopDirectoryProjection } from '../../_components/WorkshopDirectoryProjection';
import PackagePage, * as packageRoute from './(consumer)/packages/[packageId]/page';
import ExactReleasePage, * as exactReleaseRoute from './(consumer)/packages/[packageId]/releases/[version]/page';
import PublisherPage, * as publisherRoute from './(consumer)/publishers/[publisherId]/page';

const routeState = vi.hoisted(() => {
  const missing = new Error('Missing public Registry projection');
  const notFoundError = Object.assign(new Error('Not found'), {
    digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
  });

  return {
    loadDirectory: vi.fn(),
    loadExactRelease: vi.fn(),
    loadPackage: vi.fn(),
    loadPublisher: vi.fn(),
    requestDirectory: vi.fn(),
    missing,
    notFound: vi.fn((): never => {
      throw notFoundError;
    }),
    notFoundError,
  };
});

vi.mock('next/navigation', () => ({
  notFound: routeState.notFound,
}));

vi.mock('#workshop/provider/public-directory-request', () => ({
  waitForWorkshopPublicDirectoryRequest: routeState.requestDirectory,
}));

vi.mock(
  '@/modules/local-preview/ui/session/WorkshopPreviewConsumerDirectoryPage',
  () => ({ WorkshopPreviewConsumerDirectoryPage: () => null }),
);
vi.mock(
  '@/modules/local-preview/ui/session/WorkshopPreviewConsumerExactReleasePage',
  () => ({ WorkshopPreviewConsumerExactReleasePage: () => null }),
);
vi.mock(
  '@/modules/local-preview/ui/session/WorkshopPreviewConsumerPackagePage',
  () => ({ WorkshopPreviewConsumerPackagePage: () => null }),
);
vi.mock(
  '@/modules/local-preview/ui/session/WorkshopPreviewConsumerPublisherPage',
  () => ({ WorkshopPreviewConsumerPublisherPage: () => null }),
);

vi.mock('../../_lib/public-registry', () => ({
  isPublicRegistryNotFound: (error: unknown) => error === routeState.missing,
  loadExactPublicPackageRelease: routeState.loadExactRelease,
  loadLatestPublicPackage: routeState.loadPackage,
  loadPublicPackageDirectory: routeState.loadDirectory,
  loadPublicPublisher: routeState.loadPublisher,
}));

describe('Workshop public page routes', () => {
  beforeEach(() => {
    routeState.requestDirectory.mockReset().mockResolvedValue(undefined);
    routeState.loadDirectory.mockRejectedValue(routeState.missing);
    routeState.loadExactRelease.mockRejectedValue(routeState.missing);
    routeState.loadPackage.mockRejectedValue(routeState.missing);
    routeState.loadPublisher.mockRejectedValue(routeState.missing);
  });

  it.each([
    { path: '/workshop', route: workshopDirectoryRoute, staticParams: undefined },
    { path: '/workshop/packages/:packageId', route: packageRoute, staticParams: [] },
    {
      path: '/workshop/packages/:packageId/releases/:version',
      route: exactReleaseRoute,
      staticParams: [],
    },
    { path: '/workshop/publishers/:publisherId', route: publisherRoute, staticParams: [] },
  ])('declares a one-year ISR fallback for $path', ({ route, staticParams }) => {
    expect(route.revalidate).toBe(31_536_000);
    expect('dynamic' in route).toBe(false);
    expect('generateStaticParams' in route ? route.generateStaticParams() : undefined)
      .toEqual(staticParams);
  });

  it('uses the route language for directory metadata while preserving its public canonical URL', async () => {
    vi.stubEnv('PUBLIC_SITE_ORIGIN', 'https://daoyuan.example');
    try {
      const english = await workshopDirectoryRoute.generateMetadata({
        params: Promise.resolve({ locale: 'en' }),
      });
      const chinese = await workshopDirectoryRoute.generateMetadata({
        params: Promise.resolve({ locale: 'zh' }),
      });

      expect(english.title).toContain('directory');
      expect(chinese.title).toContain('目录');
      expect(chinese.description).toContain('浏览');
      expect(english.alternates?.canonical?.toString()).toBe('https://daoyuan.example/workshop');
      expect(chinese.alternates).toEqual(english.alternates);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('renders the default directory projection with no URL state dependency', async () => {
    const order: string[] = [];
    routeState.requestDirectory.mockImplementation(async () => {
      order.push('request-boundary');
    });
    routeState.loadDirectory.mockImplementation(async () => {
      order.push('registry-read');
      return { items: [] };
    });

    await expect(WorkshopDirectoryProjection()).resolves.not.toBe(undefined);

    expect(order).toEqual(['request-boundary', 'registry-read']);
    expect(routeState.requestDirectory).toHaveBeenCalledOnce();
    expect(routeState.loadDirectory).toHaveBeenCalledOnce();
    expect(routeState.loadDirectory).toHaveBeenCalledWith(null, 'all', null, null);
    expect(routeState.notFound).not.toHaveBeenCalled();
  });

  it('delivers the directory shell before the Registry read starts', () => {
    expect(WorkshopDirectoryPage()).not.toBeInstanceOf(Promise);

    expect(routeState.requestDirectory).not.toHaveBeenCalled();
    expect(routeState.loadDirectory).not.toHaveBeenCalled();
  });

  it('terminates a missing directory projection with notFound', async () => {
    await expect(WorkshopDirectoryProjection()).rejects.toBe(routeState.notFoundError);

    expect(routeState.loadDirectory).toHaveBeenCalledOnce();
    expect(routeState.notFound).toHaveBeenCalledOnce();
  });

  it('terminates a missing package with notFound', async () => {
    await expect(PackagePage({
      params: Promise.resolve({ locale: 'en', packageId: 'missing-package' }),
    })).rejects.toBe(routeState.notFoundError);

    expect(routeState.loadPackage).toHaveBeenCalledWith('missing-package');
    expect(routeState.notFound).toHaveBeenCalledOnce();
  });

  it('decodes the canonical package segment before the Registry lookup', async () => {
    const packageId = `mod:pub_v1_${'a'.repeat(32)}.http_semantics`;

    await expect(PackagePage({
      params: Promise.resolve({
        locale: 'en',
        packageId: encodeURIComponent(packageId),
      }),
    })).rejects.toBe(routeState.notFoundError);

    expect(routeState.loadPackage).toHaveBeenCalledWith(packageId);
    expect(routeState.notFound).toHaveBeenCalledOnce();
  });

  it('terminates a missing exact release with notFound', async () => {
    await expect(ExactReleasePage({
      params: Promise.resolve({
        packageId: 'missing-package',
        version: '1.0.0',
      }),
    })).rejects.toBe(routeState.notFoundError);

    expect(routeState.loadExactRelease).toHaveBeenCalledWith(
      'missing-package',
      '1.0.0',
    );
    expect(routeState.notFound).toHaveBeenCalledOnce();
  });

  it('decodes canonical exact-release segments before the Registry lookup', async () => {
    const packageId = `mod:pub_v1_${'a'.repeat(32)}.http_semantics`;

    await expect(ExactReleasePage({
      params: Promise.resolve({
        packageId: encodeURIComponent(packageId),
        version: '1.0.0',
      }),
    })).rejects.toBe(routeState.notFoundError);

    expect(routeState.loadExactRelease).toHaveBeenCalledWith(
      packageId,
      '1.0.0',
    );
    expect(routeState.notFound).toHaveBeenCalledOnce();
  });

  it('terminates a missing publisher with notFound', async () => {
    await expect(PublisherPage({
      params: Promise.resolve({ locale: 'en', publisherId: 'missing-publisher' }),
    })).rejects.toBe(routeState.notFoundError);

    expect(routeState.loadPublisher).toHaveBeenCalledWith(
      'missing-publisher',
      null,
    );
    expect(routeState.notFound).toHaveBeenCalledOnce();
  });
});
