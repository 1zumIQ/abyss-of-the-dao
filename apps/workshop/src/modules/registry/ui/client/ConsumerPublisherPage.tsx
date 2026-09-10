'use client';

import { useMemo } from 'react';

import {
  publisherPackageListQueryCodec,
} from '@/modules/registry/domain/contracts';
import {
  publisherDirectoryPath,
  publisherPageRoute,
  workshopDirectoryPath,
} from '@/modules/registry/domain/presentation';
import { PublisherProfile } from '@/modules/registry/ui/PublisherProfile';
import type {
  ConsumerRegistryActionSlots,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';
import { PublisherPagination } from '@/modules/registry/ui/PublisherPagination';

import { ConsumerBackLink } from './ConsumerBackLink';
import { ConsumerMissingContent } from './ConsumerMissingContent';
import { ConsumerPackageDirectory } from './ConsumerPackageDirectory';
import { PublisherAvatar } from './PublisherAvatar';
import { usePinnedPublisherProjection } from './use-pinned-consumer-projection';
import { useRegistryCursorState } from './use-directory-query-state';
import { useRegistryPaginationFocus } from './useRegistryPaginationFocus';

type ConsumerPublisherPageProps = Readonly<{
  actionSlots: ConsumerRegistryActionSlots;
  initialProjection: unknown | null;
  publisherId: string;
}>;

function ConsumerPublisherPageContent({
  actionSlots,
  initialProjection,
  publisherId,
}: ConsumerPublisherPageProps) {
  const {
    DirectoryPackageAction,
    DirectoryPackageStatus,
    RegistryStatus,
  } = actionSlots;
  const { cursor, setCursor } = useRegistryCursorState();
  const registryQuery = useMemo(() => ({
    kind: 'publisher' as const,
    publisherId,
    query: publisherPackageListQueryCodec.encode({
      cursor,
      limit: 60,
      query: null,
    }),
  }), [cursor, publisherId]);
  const pinned = usePinnedPublisherProjection({
    initialProjection: cursor === null ? initialProjection : null,
    query: registryQuery,
    routeKey: `publisher:${publisherId}?cursor=${cursor ?? ''}`,
  });
  const page = pinned.projection;
  const paginationFocus = useRegistryPaginationFocus({
    announcement: `下一页 ${page?.packages.items.length ?? 0} 项发布者作品已加载`,
    currentPath: cursor
      ? publisherDirectoryPath(publisherId, cursor)
      : publisherPageRoute(publisherId),
    onSelectPage: setCursor,
    ready: page !== null,
    targetId: 'publisher-packages-title',
  });
  if (page === null) {
    return (
      <ConsumerMissingContent
        checking={pinned.status === 'loading'}
        failureReason={pinned.failureReason}
        failureId={pinned.failureId}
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
          failureId={pinned.failureId}
          interactive={pinned.interactive}
          onRetry={pinned.retry}
          status={pinned.status}
        />
      </div>
      <PublisherProfile
        publisher={page.publisher}
        packageDirectory={(
          <ConsumerPackageDirectory
            items={page.packages.items}
            title="公开作品"
            titleId="publisher-packages-title"
            emptyTitle="该作者还没有公开发布的作品"
            emptyDescription="通过审核并完成发布的版本会出现在这里。"
            pagination={(
              <PublisherPagination
                publisherId={page.publisher.publisherId}
                nextCursor={page.packages.nextCursor}
              />
            )}
            showPublisher={false}
            renderAction={(item) => (
              <DirectoryPackageAction
                item={item}
                interactive={pinned.interactive}
              />
            )}
            renderStatus={(item) => (
              <DirectoryPackageStatus
                item={item}
                interactive={pinned.interactive}
              />
            )}
          />
        )}
        avatar={(
          <PublisherAvatar
            avatarUrl={page.publisher.currentAvatarUrl}
            displayName={page.publisher.currentDisplayName}
          />
        )}
        backLink={(
          <ConsumerBackLink
            fallbackHref={workshopDirectoryPath({ query: null, type: 'all', tag: null })}
          >
            返回目录
          </ConsumerBackLink>
        )}
      />
      <span aria-atomic="true" aria-live="polite" className="sr-only">
        {paginationFocus.liveMessage}
      </span>
    </div>
  );
}

export function ConsumerPublisherPage(props: ConsumerPublisherPageProps) {
  return <ConsumerPublisherPageContent {...props} />;
}
