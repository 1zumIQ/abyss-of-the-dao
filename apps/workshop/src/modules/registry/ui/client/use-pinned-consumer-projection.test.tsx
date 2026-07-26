/** @vitest-environment jsdom */

import { act, render, screen, waitFor, within } from '@testing-library/react';
import { useMemo } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopConsumerRegistryQueryV1 } from '@/modules/local-preview/worker';
import {
  consumerDirectoryPageCodec,
  consumerPublisherPageCodec,
  packageListQueryCodec,
  publisherPackageListQueryCodec,
  type ConsumerDirectoryPageV2,
} from '@/modules/registry/domain';

import {
  usePinnedDirectoryProjection,
  usePinnedPublisherProjection,
} from './use-pinned-consumer-projection';

const mockedPreview = vi.hoisted(() => ({
  query: vi.fn(),
  value: {} as Record<string, unknown>,
}));

vi.mock('@/modules/local-preview/ui/session', () => ({
  useWorkshopPreview: () => mockedPreview.value,
}));

function directoryPage(name: string, version: string): ConsumerDirectoryPageV2 {
  return {
    items: [{
      packageId: `dlc:daoyuan.${name.toLowerCase().replaceAll(' ', '_')}`,
      type: 'dlc',
      publisher: null,
      thumbnail: null,
      latestRelease: {
        version,
        displayName: name,
        summary: `${name} summary`,
        publishedAt: '2026-07-20T00:00:00.000Z',
      },
      recentAvailableVersions: [version],
    }],
    nextCursor: null,
  };
}

const directoryQuery = (query: string | null): WorkshopConsumerRegistryQueryV1 => ({
  kind: 'directory',
  query: packageListQueryCodec.encode({
    query,
    type: 'all',
    cursor: null,
    limit: 30,
  }),
});

function ProjectionState({
  initialProjection,
  query,
  routeKey,
}: Readonly<{
  initialProjection: unknown | null;
  query: WorkshopConsumerRegistryQueryV1;
  routeKey: string;
}>) {
  const pinned = usePinnedDirectoryProjection({
    initialProjection,
    query,
    routeKey,
  });
  return (
    <output
      data-testid="projection"
      data-interactive={String(pinned.interactive)}
      data-source={pinned.source}
      data-status={pinned.status}
      data-unavailable={String(pinned.unavailable)}
    >
      {pinned.projection?.items[0]?.latestRelease.displayName ?? 'closed'}
    </output>
  );
}

function PublisherProjectionState({
  initialProjection,
  publisherId,
}: Readonly<{
  initialProjection: unknown | null;
  publisherId: string;
}>) {
  const query = useMemo(() => ({
    kind: 'publisher' as const,
    publisherId,
    query: publisherPackageListQueryCodec.encode({
      cursor: null,
      limit: 30,
      query: null,
    }),
  }), [publisherId]);
  const pinned = usePinnedPublisherProjection({
    initialProjection,
    query,
    routeKey: `publisher:${publisherId}`,
  });
  return (
    <output
      data-testid="publisher-projection"
      data-source={pinned.source}
      data-status={pinned.status}
      data-unavailable={String(pinned.unavailable)}
    >
      {pinned.projection?.publisher.currentDisplayName ?? 'closed'}
    </output>
  );
}

describe('pinned consumer projection generation ownership', () => {
  beforeEach(() => {
    mockedPreview.query.mockReset();
    mockedPreview.value = {
      consumerRegistry: { query: mockedPreview.query },
      state: { readOnly: false },
    };
  });

  it('allows SSR fallback only when the tab has never pinned a Worker Index', async () => {
    mockedPreview.query.mockRejectedValue(new Error('bootstrap unavailable'));
    render(
      <ProjectionState
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('Server Alpha', '1.0.0'),
        )}
        query={directoryQuery(null)}
        routeKey="directory:all"
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('projection')).toHaveAttribute('data-status', 'failed');
    });
    expect(screen.getByTestId('projection')).toHaveTextContent('Server Alpha');
    expect(screen.getByTestId('projection')).toHaveAttribute('data-source', 'server');
    expect(screen.getByTestId('projection')).toHaveAttribute(
      'data-unavailable',
      'false',
    );
  });

  it('retains the exact Worker projection after same-route snapshot expiry', async () => {
    mockedPreview.query.mockResolvedValueOnce({
      kind: 'directory',
      projection: consumerDirectoryPageCodec.encode(
        directoryPage('Worker Beta', '2.0.0'),
      ),
    });
    const query = directoryQuery(null);
    const view = render(
      <ProjectionState
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('Server Alpha', '1.0.0'),
        )}
        query={query}
        routeKey="directory:all"
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('projection')).toHaveTextContent('Worker Beta');
    });

    mockedPreview.query.mockRejectedValueOnce(new Error('snapshot expired'));
    mockedPreview.value = {
      ...mockedPreview.value,
      state: { readOnly: true },
    };
    view.rerender(
      <ProjectionState
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('Server Gamma', '3.0.0'),
        )}
        query={query}
        routeKey="directory:all"
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('projection')).toHaveAttribute('data-status', 'failed');
    });
    expect(screen.getByTestId('projection')).toHaveTextContent('Worker Beta');
    expect(screen.getByTestId('projection')).toHaveAttribute('data-source', 'worker');
    expect(screen.getByTestId('projection')).toHaveAttribute(
      'data-interactive',
      'false',
    );
    expect(screen.getByTestId('projection')).not.toHaveTextContent('Server Gamma');
  });

  it('shares failure health and keeps cache-only remounts read-only', async () => {
    const initialProjection = consumerDirectoryPageCodec.encode(
      directoryPage('Server Alpha', '1.0.0'),
    );
    const workerProjection = consumerDirectoryPageCodec.encode(
      directoryPage('Worker Beta', '2.0.0'),
    );
    const query = directoryQuery(null);
    let rejectSecond!: (reason: unknown) => void;
    mockedPreview.query
      .mockResolvedValueOnce({
        kind: 'directory',
        projection: workerProjection,
      })
      .mockReturnValueOnce(new Promise((_, reject) => {
        rejectSecond = reject;
      }));
    const projection = () => (
      <ProjectionState
        initialProjection={initialProjection}
        query={query}
        routeKey="directory:shared"
      />
    );
    const first = render(projection());
    await waitFor(() => {
      expect(within(first.container).getByTestId('projection')).toHaveAttribute(
        'data-interactive',
        'true',
      );
    });

    const second = render(projection());
    expect(within(second.container).getByTestId('projection'))
      .toHaveTextContent('Worker Beta');
    expect(within(second.container).getByTestId('projection')).toHaveAttribute(
      'data-status',
      'loading',
    );
    expect(within(second.container).getByTestId('projection')).toHaveAttribute(
      'data-interactive',
      'false',
    );

    mockedPreview.value = {
      ...mockedPreview.value,
      state: { readOnly: true },
    };
    first.rerender(projection());
    second.rerender(projection());
    expect(within(first.container).getByTestId('projection')).toHaveAttribute(
      'data-interactive',
      'false',
    );
    expect(within(second.container).getByTestId('projection')).toHaveAttribute(
      'data-interactive',
      'false',
    );

    mockedPreview.value = {
      ...mockedPreview.value,
      state: { readOnly: false },
    };
    first.rerender(projection());
    second.rerender(projection());
    expect(within(first.container).getByTestId('projection')).toHaveAttribute(
      'data-interactive',
      'true',
    );
    expect(within(second.container).getByTestId('projection')).toHaveAttribute(
      'data-interactive',
      'false',
    );

    await act(async () => rejectSecond(new Error('snapshot unavailable')));
    expect(within(first.container).getByTestId('projection'))
      .toHaveAttribute('data-status', 'failed');
    expect(within(second.container).getByTestId('projection'))
      .toHaveAttribute('data-status', 'failed');
    expect(within(first.container).getByTestId('projection')).toHaveAttribute(
      'data-interactive',
      'false',
    );

    first.unmount();
    second.unmount();
    mockedPreview.query.mockReturnValueOnce(new Promise(() => undefined));
    const remounted = render(projection());
    expect(within(remounted.container).getByTestId('projection'))
      .toHaveTextContent('Worker Beta');
    expect(within(remounted.container).getByTestId('projection')).toHaveAttribute(
      'data-status',
      'failed',
    );
    expect(within(remounted.container).getByTestId('projection')).toHaveAttribute(
      'data-interactive',
      'false',
    );
  });

  it('uses the empty server snapshot during selective hydration', async () => {
    const query = directoryQuery(null);
    mockedPreview.query.mockResolvedValueOnce({
      kind: 'directory',
      projection: consumerDirectoryPageCodec.encode(
        directoryPage('Worker Pinned', '2.0.0'),
      ),
    });
    const client = render(
      <ProjectionState
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('Server Initial', '1.0.0'),
        )}
        query={query}
        routeKey="directory:hydration"
      />,
    );
    await waitFor(() => {
      expect(client.getByTestId('projection')).toHaveTextContent('Worker Pinned');
    });
    client.unmount();

    const queryCount = mockedPreview.query.mock.calls.length;
    const serverMarkup = renderToString(
      <ProjectionState
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('Server Hydration', '3.0.0'),
        )}
        query={query}
        routeKey="directory:hydration"
      />,
    );

    expect(serverMarkup).toContain('Server Hydration');
    expect(serverMarkup).not.toContain('Worker Pinned');
    expect(serverMarkup).toContain('data-source="server"');
    expect(mockedPreview.query).toHaveBeenCalledTimes(queryCount);
  });

  it('fails closed on an uncached route and restores only its cached Worker route', async () => {
    mockedPreview.query.mockResolvedValueOnce({
      kind: 'directory',
      projection: consumerDirectoryPageCodec.encode(
        directoryPage('Worker Alpha', '2.0.0'),
      ),
    });
    const firstQuery = directoryQuery(null);
    const view = render(
      <ProjectionState
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('Server Alpha', '1.0.0'),
        )}
        query={firstQuery}
        routeKey="directory:all"
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('projection')).toHaveTextContent('Worker Alpha');
    });

    let rejectSecond!: (reason: unknown) => void;
    mockedPreview.query.mockReturnValueOnce(new Promise((_, reject) => {
      rejectSecond = reject;
    }));
    const secondQuery = directoryQuery('second');
    view.rerender(
      <ProjectionState
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('Server Second', '3.0.0'),
        )}
        query={secondQuery}
        routeKey="directory:second"
      />,
    );

    expect(screen.getByTestId('projection')).toHaveTextContent('closed');
    expect(screen.getByTestId('projection')).toHaveAttribute('data-status', 'loading');
    expect(screen.getByTestId('projection')).not.toHaveTextContent('Worker Alpha');
    expect(screen.getByTestId('projection')).not.toHaveTextContent('Server Second');

    await act(async () => rejectSecond(new Error('route unavailable')));
    expect(screen.getByTestId('projection')).toHaveTextContent('closed');
    expect(screen.getByTestId('projection')).toHaveAttribute('data-status', 'failed');
    expect(screen.getByTestId('projection')).toHaveAttribute(
      'data-unavailable',
      'true',
    );

    let rejectReturn!: (reason: unknown) => void;
    mockedPreview.query.mockReturnValueOnce(new Promise((_, reject) => {
      rejectReturn = reject;
    }));
    view.rerender(
      <ProjectionState
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('Changed Server Alpha', '4.0.0'),
        )}
        query={firstQuery}
        routeKey="directory:all"
      />,
    );
    expect(screen.getByTestId('projection')).toHaveTextContent('Worker Alpha');
    expect(screen.getByTestId('projection')).not.toHaveTextContent('Server Second');
    expect(screen.getByTestId('projection')).not.toHaveTextContent('Changed Server Alpha');

    await act(async () => rejectReturn(new Error('return unavailable')));
    expect(screen.getByTestId('projection')).toHaveTextContent('Worker Alpha');
    expect(screen.getByTestId('projection')).toHaveAttribute('data-status', 'failed');
    expect(screen.getByTestId('projection')).toHaveAttribute('data-source', 'worker');
  });

  it('treats authoritative Worker not-found as establishing takeover', async () => {
    const firstPublisherId = `pub_v1_${'a'.repeat(32)}`;
    const secondPublisherId = `pub_v1_${'b'.repeat(32)}`;
    mockedPreview.query.mockResolvedValueOnce({
      kind: 'not-found',
      resource: 'publisher',
    });
    const view = render(
      <PublisherProjectionState
        initialProjection={null}
        publisherId={firstPublisherId}
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('publisher-projection'))
        .toHaveAttribute('data-status', 'not-found');
    });

    mockedPreview.query.mockRejectedValueOnce(new Error('route unavailable'));
    view.rerender(
      <PublisherProjectionState
        initialProjection={consumerPublisherPageCodec.encode({
          publisher: {
            publisherId: secondPublisherId,
            currentDisplayName: 'Server Publisher',
            currentAvatarUrl: null,
          },
          packages: { items: [], nextCursor: null },
        })}
        publisherId={secondPublisherId}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('publisher-projection'))
        .toHaveAttribute('data-unavailable', 'true');
    });
    expect(screen.getByTestId('publisher-projection')).toHaveTextContent('closed');
    expect(screen.getByTestId('publisher-projection'))
      .not.toHaveTextContent('Server Publisher');
  });
});
