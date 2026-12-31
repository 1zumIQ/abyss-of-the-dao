import * as Effect from 'effect/Effect';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '@daoyuan/i18n/core';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  consumerExactReleasePageCodec,
  consumerPackagePageCodec,
  consumerPublisherPageCodec,
} from '@daoyuan/registry/domain/public-index-query';

import { messages } from '@/app/workshop/_lib/application-messages';

import * as workshopDirectoryRoute from './(consumer)/(registry)/page';
import { WorkshopDirectoryProjection } from '../../_components/WorkshopDirectoryProjection';
import PackagePage, * as packageRoute from './(consumer)/(registry)/packages/[packageId]/page';
import ExactReleasePage, * as exactReleaseRoute from './(consumer)/(registry)/packages/[packageId]/releases/[version]/page';
import PublisherPage, * as publisherRoute from './(consumer)/(registry)/publishers/[publisherId]/page';

const routeState = vi.hoisted(() => {
  const missing = new Error('Missing public Registry projection');
  const notFoundError = Object.assign(new Error('Not found'), {
    digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
  });

  return {
    loadCover: vi.fn(),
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

vi.mock('../../_lib/public-registry', () => ({
  isPublicRegistryNotFound: (error: unknown) => error === routeState.missing,
  loadExactPublicPackageRelease: routeState.loadExactRelease,
  loadLatestPublicPackage: routeState.loadPackage,
  loadPublicPackageCover: routeState.loadCover,
  loadPublicReleaseContent: () => Effect.succeed(null),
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

  it.each([
    // A list's URL state would otherwise bail its stored document out to client rendering.
    { path: '/workshop', route: workshopDirectoryRoute, dynamic: 'force-static', staticParams: undefined },
    { path: '/workshop/packages/:packageId', route: packageRoute, dynamic: undefined, staticParams: [] },
    {
      path: '/workshop/packages/:packageId/releases/:version',
      route: exactReleaseRoute,
      dynamic: undefined,
      staticParams: [],
    },
    { path: '/workshop/publishers/:publisherId', route: publisherRoute, dynamic: 'force-static', staticParams: [] },
  ])('declares a one-year ISR fallback for $path', ({ route, dynamic, staticParams }) => {
    expect(route.revalidate).toBe(31_536_000);
    expect('dynamic' in route ? route.dynamic : undefined).toBe(dynamic);
    expect('generateStaticParams' in route ? route.generateStaticParams() : undefined)
      .toEqual(staticParams);
  });

  it.each(['en', 'zh'] as const)('words directory metadata in the route language (%s)', async (locale) => {
    const metadata = await workshopDirectoryRoute.generateMetadata({
      params: Promise.resolve({ locale }),
    });

    expect(metadata).toMatchObject({
      title: translate(messages, locale, 'metadata.publicDirectory'),
      description: translate(messages, locale, 'metadata.publicDirectoryDescription'),
    });
  });

  it('names each language address of the directory', async () => {
    vi.stubEnv('PUBLIC_SITE_ORIGIN', 'https://daoyuan.example');
    try {
      const english = await workshopDirectoryRoute.generateMetadata({
        params: Promise.resolve({ locale: 'en' }),
      });
      const chinese = await workshopDirectoryRoute.generateMetadata({
        params: Promise.resolve({ locale: 'zh' }),
      });

      expect(english.alternates?.canonical?.toString()).toBe('https://daoyuan.example/workshop');
      expect(chinese.alternates?.canonical?.toString()).toBe('https://daoyuan.example/workshop/zh');
      expect(chinese.alternates?.languages).toEqual(english.alternates?.languages);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('renders the default directory projection with no URL state dependency', async () => {
    routeState.loadDirectory.mockResolvedValue({ items: [] });

    await expect(WorkshopDirectoryProjection()).resolves.not.toBe(undefined);

    expect(routeState.loadDirectory).toHaveBeenCalledWith(null, 'all', null, null);
    expect(routeState.notFound).not.toHaveBeenCalled();
  });

  it('terminates a missing directory projection with notFound', async () => {
    await expect(WorkshopDirectoryProjection()).rejects.toBe(routeState.notFoundError);

    expect(routeState.loadDirectory).toHaveBeenCalledOnce();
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

  it('decodes canonical exact-release segments before the Registry lookup', async () => {
    const packageId = `mod:pub_v1_${'a'.repeat(32)}.http_semantics`;

    await expect(ExactReleasePage({
      params: Promise.resolve({
        locale: 'en',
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

describe('Workshop public page metadata', () => {
  const origin = 'https://daoyuan.example';
  const publisherId = `pub_v1_${'a'.repeat(32)}`;
  const packageId = `mod:${publisherId}.snow`;
  const publisher = { publisherId, currentDisplayName: 'Snow Author', currentAvatarUrl: null };
  const releaseSummary = {
    version: '1.2.0',
    displayName: 'Snowfield',
    summary: 'A quiet field of snow.',
    tags: ['story'] as ['story'],
    publishedAt: '2026-07-20T00:00:00.000Z',
  };
  const release = {
    ...releaseSummary,
    packageId,
    type: 'mod' as const,
    publisher,
    availability: 'available' as const,
    contentCounts: { openingPresets: 0, worldbook: 1, character: 0, regex: 0, script: 0, styles: 0, assets: 0 },
    relationCounts: { dependencies: 0, conflicts: 0 },
    relations: { dependencies: [], conflicts: [], ineligibleComponentIds: [], totalCount: 0, truncated: false },
    artifact: { sha256: 'a'.repeat(64), byteLength: 2_048, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
  };
  const history = {
    packageId,
    type: 'mod' as const,
    releases: [{ ...releaseSummary, availability: 'available' as const }],
  };
  const projections = {
    package: consumerPackagePageCodec.encode({
      detail: { packageId, type: 'mod', publisher, latestRelease: release },
      history,
    }),
    release: consumerExactReleasePageCodec.encode({
      package: { packageId, type: 'mod', publisher, latestRelease: { ...releaseSummary, availability: 'available' } },
      release,
      history,
    }),
    // The first of several publisher pages: the client follows its cursor.
    publisher: consumerPublisherPageCodec.encode({
      publisher,
      packages: {
        items: [{
          packageId,
          type: 'mod',
          publisher,
          thumbnail: null,
          latestRelease: releaseSummary,
          recentAvailableVersions: ['1.2.0'],
        }],
        nextCursor: 'publisher_next',
      },
    }),
  };
  const encodedPackage = encodeURIComponent(packageId);

  beforeEach(() => {
    vi.stubEnv('PUBLIC_SITE_ORIGIN', origin);
    routeState.loadPackage.mockReset().mockResolvedValue(projections.package);
    routeState.loadExactRelease.mockReset().mockResolvedValue(projections.release);
    routeState.loadPublisher.mockReset().mockResolvedValue(projections.publisher);
    routeState.notFound.mockClear();
    return () => {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    };
  });

  it.each([
    ['en', ''],
    ['zh', '/zh'],
  ] as const)('names package, release and publisher pages from their loaded projections (%s)', async (locale, prefix) => {
    const decodes = [consumerPackagePageCodec, consumerExactReleasePageCodec, consumerPublisherPageCodec]
      .map((codec) => vi.spyOn(codec.decodedSchema, 'parse'));

    const [packageMetadata, releaseMetadata, publisherMetadata] = await Promise.all([
      packageRoute.generateMetadata({ params: Promise.resolve({ locale, packageId: encodedPackage }) }),
      exactReleaseRoute.generateMetadata({
        params: Promise.resolve({ locale, packageId: encodedPackage, version: '1.2.0' }),
      }),
      publisherRoute.generateMetadata({ params: Promise.resolve({ locale, publisherId }) }),
    ]);

    expect(packageMetadata).toMatchObject({
      title: 'Snowfield',
      description: 'A quiet field of snow.',
      alternates: { canonical: `${origin}/workshop${prefix}/packages/${encodedPackage}` },
      openGraph: { images: [{ url: `${origin}/api/og/workshop/packages/${encodedPackage}?lang=${locale}` }] },
    });
    expect(releaseMetadata).toMatchObject({
      title: 'Snowfield v1.2.0',
      description: 'A quiet field of snow.',
      alternates: { canonical: `${origin}/workshop${prefix}/packages/${encodedPackage}/releases/1.2.0` },
      openGraph: { images: [{ url: `${origin}/api/og/workshop/packages/${encodedPackage}/releases/1.2.0?lang=${locale}` }] },
    });
    expect(publisherMetadata).toMatchObject({
      title: 'Snow Author',
      description: translate(messages, locale, 'metadata.publisherDescription', { publisher: 'Snow Author' }),
      alternates: { canonical: `${origin}/workshop${prefix}/publishers/${publisherId}` },
      openGraph: { images: [{ url: `${origin}/api/og/workshop?lang=${locale}` }] },
    });
    expect(routeState.loadPublisher).toHaveBeenCalledWith(publisherId, null);
    expect(decodes.map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('gives the package and release pages the cover their first HTML shows', async () => {
    const cover = { url: 'https://content.example/cover.webp', width: 600, height: 800, blurDataURL: 'data:image/webp;base64,AAAA' };
    routeState.loadCover.mockResolvedValue(cover);

    const pages = await Promise.all([
      PackagePage({ params: Promise.resolve({ locale: 'en', packageId: encodedPackage }) }),
      ExactReleasePage({ params: Promise.resolve({ locale: 'en', packageId: encodedPackage, version: '1.2.0' }) }),
    ]);

    expect(pages.map((page) => page.props.initialCover)).toEqual([cover, cover]);
    expect(routeState.loadCover).toHaveBeenCalledWith(packageId);
  });

  it('describes a package with no selectable version in the route language', async () => {
    routeState.loadPackage.mockResolvedValue(consumerPackagePageCodec.encode({
      detail: { packageId, type: 'mod', publisher, latestRelease: null },
      history: { ...history, releases: [{ ...releaseSummary, availability: 'yanked' }] },
    }));

    await expect(packageRoute.generateMetadata({
      params: Promise.resolve({ locale: 'zh', packageId: encodedPackage }),
    })).resolves.toMatchObject({
      title: 'snow',
      description: translate(messages, 'zh', 'metadata.noSelectableVersion'),
    });
  });

  it('answers a missing page with notFound', async () => {
    routeState.loadPublisher.mockRejectedValue(routeState.missing);

    await expect(publisherRoute.generateMetadata({
      params: Promise.resolve({ locale: 'en', publisherId }),
    })).rejects.toBe(routeState.notFoundError);
    expect(routeState.notFound).toHaveBeenCalledOnce();
  });
});
