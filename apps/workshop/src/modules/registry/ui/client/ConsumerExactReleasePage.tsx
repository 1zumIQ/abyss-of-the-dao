'use client';

import { useMemo } from 'react';

import type {
  ConsumerRegistryActionSlots,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';
import {
  packagePageRoute,
  workshopDirectoryPath,
} from '@/modules/registry/domain/presentation';
import { ConsumerMissingContent } from './ConsumerMissingContent';
import { ConsumerReleaseView } from './ConsumerReleaseView';
import { usePackageDownloadCount } from './use-package-download-counts';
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
  const downloadCount = usePackageDownloadCount(packageId);
  const page = pinned.projection;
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

  const isLatest = page.release.version === page.package.latestRelease?.version;
  return (
    <div data-registry-source={pinned.source}>
      <div className="l-container">
        <RegistryStatus
          failureCategory={pinned.failureCategory}
          failureId={pinned.failureId}
          interactive={pinned.interactive}
          onRetry={pinned.retry}
          status={pinned.status}
        />
      </div>
      <ConsumerReleaseView
        downloadCount={downloadCount}
        release={page.release}
        history={page.history}
        isLatest={isLatest}
        back={isLatest
          ? {
            fallbackHref: workshopDirectoryPath({ query: null, type: 'all', tag: null }),
            label: '返回目录',
          }
          : {
            fallbackHref: packagePageRoute(page.release.packageId),
            label: '返回作品页',
          }}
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
