/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useMemo } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopConsumerRegistryQueryV1 } from '@daoyuan/registry/client';
import {
  consumerDirectoryPageCodec,
  consumerPublisherPageCodec,
  type ConsumerDirectoryPageV1,
} from '@daoyuan/registry/domain/public-index-query';
import {
  packageListQueryCodec,
  publisherPackageListQueryCodec,
} from '@daoyuan/registry/domain/contracts';

import {
  usePinnedDirectoryProjection,
  usePinnedPublisherProjection,
} from './use-pinned-consumer-projection';

const mockedRegistry = vi.hoisted(() => ({
  query: vi.fn(),
  retry: vi.fn(),
  value: {} as Record<string, unknown>,
}));

vi.mock(
  '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext',
  () => ({
    useWorkshopConsumerRegistry: () => mockedRegistry.value,
  }),
);

function directoryPage(name: string, version: string): ConsumerDirectoryPageV1 {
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
        tags: ['story'],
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
    tag: null,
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
    <>
      <output
        data-testid="projection"
        data-interactive={String(pinned.interactive)}
        data-source={pinned.source}
        data-status={pinned.status}
        data-unavailable={String(pinned.unavailable)}
      >
        {pinned.projection?.items[0]?.latestRelease.displayName ?? 'closed'}
      </output>
      <button type="button" onClick={pinned.retry}>retry</button>
    </>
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
    mockedRegistry.query.mockReset();
    mockedRegistry.retry.mockReset();
    mockedRegistry.retry.mockResolvedValue(true);
    mockedRegistry.value = {
      consumerRegistry: { query: mockedRegistry.query },
      failureReason: null,
      readOnly: false,
      retry: mockedRegistry.retry,
      status: 'ready',
    };
  });

  it('allows SSR fallback only when the tab has never pinned a Registry Index', async () => {
    mockedRegistry.query.mockRejectedValue(new Error('bootstrap unavailable'));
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

  it('retries the same route in place after Registry bootstrap recovers', async () => {
    let resolveRetry!: (value: boolean) => void;
    mockedRegistry.retry.mockReturnValue(new Promise((resolve) => {
      resolveRetry = resolve;
    }));
    mockedRegistry.query
      .mockRejectedValueOnce(new Error('bootstrap unavailable'))
      .mockResolvedValueOnce({
        kind: 'directory',
        projection: consumerDirectoryPageCodec.encode(
          directoryPage('Recovered Registry', '2.0.0'),
        ),
      });
    render(
      <ProjectionState
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('Server Alpha', '1.0.0'),
        )}
        query={directoryQuery(null)}
        routeKey="directory:retry"
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('projection')).toHaveAttribute(
        'data-status',
        'failed',
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'retry' }));
    fireEvent.click(screen.getByRole('button', { name: 'retry' }));
    expect(mockedRegistry.retry).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('projection')).toHaveAttribute(
      'data-status',
      'loading',
    );

    await act(async () => resolveRetry(true));
    await waitFor(() => {
      expect(screen.getByTestId('projection')).toHaveTextContent(
        'Recovered Registry',
      );
    });
    expect(mockedRegistry.query).toHaveBeenCalledTimes(2);
  });

  it('does not duplicate a failed Registry bootstrap during one retry', async () => {
    mockedRegistry.query.mockRejectedValue(
      new Error('bootstrap unavailable'),
    );
    mockedRegistry.retry.mockResolvedValue(false);
    render(
      <ProjectionState
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('Server Alpha', '1.0.0'),
        )}
        query={directoryQuery(null)}
        routeKey="directory:offline-retry"
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('projection')).toHaveAttribute(
        'data-status',
        'failed',
      );
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'retry' }));
      await Promise.resolve();
    });

    expect(mockedRegistry.retry).toHaveBeenCalledTimes(1);
    expect(mockedRegistry.query).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('projection')).toHaveAttribute(
      'data-status',
      'failed',
    );
  });

  it('retains the exact Registry projection after same-route snapshot expiry', async () => {
    mockedRegistry.query.mockResolvedValueOnce({
      kind: 'directory',
      projection: consumerDirectoryPageCodec.encode(
        directoryPage('Registry Beta', '2.0.0'),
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
      expect(screen.getByTestId('projection')).toHaveTextContent('Registry Beta');
    });

    mockedRegistry.query.mockRejectedValueOnce(new Error('snapshot expired'));
    mockedRegistry.value = {
      ...mockedRegistry.value,
      readOnly: true,
      status: 'expired',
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
    expect(screen.getByTestId('projection')).toHaveTextContent('Registry Beta');
    expect(screen.getByTestId('projection')).toHaveAttribute(
      'data-source',
      'registry',
    );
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
    const registryProjection = consumerDirectoryPageCodec.encode(
      directoryPage('Registry Beta', '2.0.0'),
    );
    const query = directoryQuery(null);
    let rejectSecond!: (reason: unknown) => void;
    mockedRegistry.query
      .mockResolvedValueOnce({
        kind: 'directory',
        projection: registryProjection,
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
      .toHaveTextContent('Registry Beta');
    expect(within(second.container).getByTestId('projection')).toHaveAttribute(
      'data-status',
      'loading',
    );
    expect(within(second.container).getByTestId('projection')).toHaveAttribute(
      'data-interactive',
      'false',
    );

    mockedRegistry.value = {
      ...mockedRegistry.value,
      readOnly: true,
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

    mockedRegistry.value = {
      ...mockedRegistry.value,
      readOnly: false,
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
    mockedRegistry.query.mockReturnValueOnce(new Promise(() => undefined));
    const remounted = render(projection());
    expect(within(remounted.container).getByTestId('projection'))
      .toHaveTextContent('Registry Beta');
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
    mockedRegistry.query.mockResolvedValueOnce({
      kind: 'directory',
      projection: consumerDirectoryPageCodec.encode(
        directoryPage('Registry Pinned', '2.0.0'),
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
      expect(client.getByTestId('projection')).toHaveTextContent('Registry Pinned');
    });
    client.unmount();

    const queryCount = mockedRegistry.query.mock.calls.length;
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
    expect(serverMarkup).not.toContain('Registry Pinned');
    expect(serverMarkup).toContain('data-source="server"');
    expect(mockedRegistry.query).toHaveBeenCalledTimes(queryCount);
  });

  it('fails closed on an uncached route and restores only its cached Registry route', async () => {
    mockedRegistry.query.mockResolvedValueOnce({
      kind: 'directory',
      projection: consumerDirectoryPageCodec.encode(
        directoryPage('Registry Alpha', '2.0.0'),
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
      expect(screen.getByTestId('projection')).toHaveTextContent('Registry Alpha');
    });

    let rejectSecond!: (reason: unknown) => void;
    mockedRegistry.query.mockReturnValueOnce(new Promise((_, reject) => {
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
    expect(screen.getByTestId('projection')).not.toHaveTextContent('Registry Alpha');
    expect(screen.getByTestId('projection')).not.toHaveTextContent('Server Second');

    await act(async () => rejectSecond(new Error('route unavailable')));
    expect(screen.getByTestId('projection')).toHaveTextContent('closed');
    expect(screen.getByTestId('projection')).toHaveAttribute('data-status', 'failed');
    expect(screen.getByTestId('projection')).toHaveAttribute(
      'data-unavailable',
      'true',
    );

    let rejectReturn!: (reason: unknown) => void;
    mockedRegistry.query.mockReturnValueOnce(new Promise((_, reject) => {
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
    expect(screen.getByTestId('projection')).toHaveTextContent('Registry Alpha');
    expect(screen.getByTestId('projection')).not.toHaveTextContent('Server Second');
    expect(screen.getByTestId('projection')).not.toHaveTextContent('Changed Server Alpha');

    await act(async () => rejectReturn(new Error('return unavailable')));
    expect(screen.getByTestId('projection')).toHaveTextContent('Registry Alpha');
    expect(screen.getByTestId('projection')).toHaveAttribute('data-status', 'failed');
    expect(screen.getByTestId('projection')).toHaveAttribute(
      'data-source',
      'registry',
    );
  });

  it('treats authoritative Registry not-found as establishing takeover', async () => {
    const firstPublisherId = `pub_v1_${'a'.repeat(32)}`;
    const secondPublisherId = `pub_v1_${'b'.repeat(32)}`;
    mockedRegistry.query.mockResolvedValueOnce({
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

    mockedRegistry.query.mockRejectedValueOnce(new Error('route unavailable'));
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
