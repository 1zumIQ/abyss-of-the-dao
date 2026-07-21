'use client';

import { useMemo } from 'react';

import {
  opaqueRegistryCursorSchemaV1,
  publisherPackageListQueryCodec,
} from '@/modules/registry/domain';
import { PublisherProfile } from '@/modules/registry/ui';

import { ConsumerMissingContent } from './ConsumerMissingContent';
import { DirectoryPackageIntentAction } from './PackageIntentActions';
import { usePinnedPublisherProjection } from './use-pinned-consumer-projection';

type ConsumerPublisherPageProps = Readonly<{
  cursor: string | null;
  initialProjection: unknown | null;
  publisherId: string;
}>;

function ConsumerPublisherPageContent({
  cursor,
  initialProjection,
  publisherId,
}: ConsumerPublisherPageProps) {
  const workerQuery = useMemo(() => ({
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
    query: workerQuery,
    routeKey: `publisher:${publisherId}?cursor=${cursor ?? ''}`,
  });
  const page = pinned.projection;
  if (page === null) {
    return (
      <ConsumerMissingContent
        checking={pinned.status === 'loading'}
        unavailable={pinned.unavailable}
      />
    );
  }

  return (
    <div data-registry-source={pinned.source}>
      <PublisherProfile
        publisher={page.publisher}
        packages={page.packages.items}
        nextCursor={page.packages.nextCursor}
        renderPackageAction={(item) => (
          <DirectoryPackageIntentAction
            item={item}
            interactive={pinned.interactive}
            status={pinned.status}
          />
        )}
      />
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
