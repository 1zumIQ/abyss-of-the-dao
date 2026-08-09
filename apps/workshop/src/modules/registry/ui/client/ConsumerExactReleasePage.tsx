'use client';

import { useMemo } from 'react';

import type {
  ConsumerRegistryActionSlots,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';
import { ConsumerMissingContent } from './ConsumerMissingContent';
import { ConsumerReleaseView } from './ConsumerReleaseView';
import { usePinnedExactReleaseProjection } from './use-pinned-consumer-projection';

export function ConsumerExactReleasePage({
  actionSlots,
  initialProjection,
  packageId,
  version,
}: Readonly<{
  actionSlots: ConsumerRegistryActionSlots;
  initialProjection: unknown | null;
  packageId: string;
  version: string;
}>) {
  const {
    ExactReleaseAction,
    RegistryStatus,
  } = actionSlots;
  const query = useMemo(() => ({
    kind: 'exact-release' as const,
    packageId,
    version,
  }), [packageId, version]);
  const pinned = usePinnedExactReleaseProjection({
    initialProjection,
    query,
    routeKey: `release:${packageId}@${version}`,
  });
  const page = pinned.projection;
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
    <div data-registry-source={pinned.source}>
      <div className="l-container">
        <RegistryStatus
          failureCategory={pinned.failureCategory}
          interactive={pinned.interactive}
          onRetry={pinned.retry}
          status={pinned.status}
        />
      </div>
      <ConsumerReleaseView
        release={page.release}
        history={page.history}
        isLatest={page.release.version === page.package.latestRelease?.version}
        actions={(
          <ExactReleaseAction
            packageId={page.release.packageId}
            version={page.release.version}
            availability={page.release.availability}
            interactive={pinned.interactive}
          />
        )}
      />
    </div>
  );
}
