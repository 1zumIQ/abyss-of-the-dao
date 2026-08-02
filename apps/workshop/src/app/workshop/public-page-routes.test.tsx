import { beforeEach, describe, expect, it, vi } from 'vitest';

import WorkshopDirectoryPage from './(consumer)/page';
import PackagePage from './(consumer)/packages/[packageId]/page';
import ExactReleasePage from './(consumer)/packages/[packageId]/releases/[version]/page';
import PublisherPage from './(consumer)/publishers/[publisherId]/page';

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

vi.mock('./_lib/public-registry', () => ({
  isPublicRegistryNotFound: (error: unknown) => error === routeState.missing,
  loadExactPublicPackageRelease: routeState.loadExactRelease,
  loadLatestPublicPackage: routeState.loadPackage,
  loadPublicPackageDirectory: routeState.loadDirectory,
  loadPublicPublisher: routeState.loadPublisher,
}));

describe('Workshop public page routes', () => {
  beforeEach(() => {
    routeState.loadDirectory.mockRejectedValue(routeState.missing);
    routeState.loadExactRelease.mockRejectedValue(routeState.missing);
    routeState.loadPackage.mockRejectedValue(routeState.missing);
    routeState.loadPublisher.mockRejectedValue(routeState.missing);
  });

  it('terminates invalid public filters before reading Registry data', async () => {
    await expect(WorkshopDirectoryPage({
      searchParams: Promise.resolve({ query: 'x'.repeat(257) }),
    })).rejects.toBe(routeState.notFoundError);

    expect(routeState.loadDirectory).not.toHaveBeenCalled();
    expect(routeState.notFound).toHaveBeenCalledOnce();
  });

  it('terminates a missing directory projection with notFound', async () => {
    await expect(WorkshopDirectoryPage({
      searchParams: Promise.resolve({ cursor: 'missing' }),
    })).rejects.toBe(routeState.notFoundError);

    expect(routeState.loadDirectory).toHaveBeenCalledOnce();
    expect(routeState.notFound).toHaveBeenCalledOnce();
  });

  it('terminates a missing package with notFound', async () => {
    await expect(PackagePage({
      params: Promise.resolve({ packageId: 'missing-package' }),
    })).rejects.toBe(routeState.notFoundError);

    expect(routeState.loadPackage).toHaveBeenCalledWith('missing-package');
    expect(routeState.notFound).toHaveBeenCalledOnce();
  });

  it('decodes the canonical package segment before the Registry lookup', async () => {
    const packageId = `mod:pub_v1_${'a'.repeat(32)}.http_semantics`;

    await expect(PackagePage({
      params: Promise.resolve({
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
      params: Promise.resolve({ publisherId: 'missing-publisher' }),
      searchParams: Promise.resolve({}),
    })).rejects.toBe(routeState.notFoundError);

    expect(routeState.loadPublisher).toHaveBeenCalledWith(
      'missing-publisher',
      null,
    );
    expect(routeState.notFound).toHaveBeenCalledOnce();
  });
});
