'use client';

import { useMemo } from 'react';

import {
  opaqueRegistryCursorSchemaV1,
  publisherPackageListQueryCodec,
} from '@/modules/registry/domain/contracts';
import {
  publisherDirectoryPath,
  publisherPageRoute,
} from '@/modules/registry/domain/presentation';
import { PublisherProfile } from '@/modules/registry/ui/PublisherProfile';
import type {
  ConsumerRegistryActionSlots,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';

import { ConsumerMissingContent } from './ConsumerMissingContent';
import { usePinnedPublisherProjection } from './use-pinned-consumer-projection';
import { useRegistryPaginationFocus } from './useRegistryPaginationFocus';

type ConsumerPublisherPageProps = Readonly<{
  actionSlots: ConsumerRegistryActionSlots;
  cursor: string | null;
  initialProjection: unknown | null;
  publisherId: string;
}>;

function ConsumerPublisherPageContent({
  actionSlots,
  cursor,
  initialProjection,
  publisherId,
}: ConsumerPublisherPageProps) {
  const {
    DirectoryPackageAction,
    RegistryStatus,
  } = actionSlots;
  const registryQuery = useMemo(() => ({
    kind: 'publisher' as const,
    publisherId,
    query: publisherPackageListQueryCodec.encode({
      cursor,
      limit: 30,
      query: null,
    }),
  }), [cursor, publisherId]);
  const pinned = usePinnedPublisherProjection({
    initialProjection,
    query: registryQuery,
    routeKey: `publisher:${publisherId}?cursor=${cursor ?? ''}`,
  });
  const page = pinned.projection;
  const paginationFocus = useRegistryPaginationFocus({
    announcement: `下一页 ${page?.packages.items.length ?? 0} 项发布者作品已加载`,
    currentPath: cursor
      ? publisherDirectoryPath(publisherId, cursor)
      : publisherPageRoute(publisherId),
    ready: page !== null,
    targetId: 'publisher-packages-title',
  });
  if (page === null) {
    return (
      <ConsumerMissingContent
        checking={pinned.status === 'loading'}
        failureReason={pinned.failureReason}
        onRetry={pinned.retry}
        unavailable={pinned.unavailable}
      />
    );
  }

  return (
    <div
      data-registry-source={pinned.source}
      onClickCapture={paginationFocus.onClickCapture}
    >
      <div className="l-container">
        <RegistryStatus
          failureCategory={pinned.failureCategory}
          interactive={pinned.interactive}
          onRetry={pinned.retry}
          status={pinned.status}
        />
      </div>
      <PublisherProfile
        publisher={page.publisher}
        packages={page.packages.items}
        nextCursor={page.packages.nextCursor}
        renderPackageAction={(item) => (
          <DirectoryPackageAction
            item={item}
            interactive={pinned.interactive}
          />
        )}
      />
      <span aria-atomic="true" aria-live="polite" className="sr-only">
        {paginationFocus.liveMessage}
      </span>
    </div>
  );
}

export function ConsumerPublisherPage(props: ConsumerPublisherPageProps) {
  if (
    props.cursor !== null
    && !opaqueRegistryCursorSchemaV1.safeParse(props.cursor).success
  ) {
    return <ConsumerMissingContent />;
  }
  return <ConsumerPublisherPageContent {...props} />;
}
