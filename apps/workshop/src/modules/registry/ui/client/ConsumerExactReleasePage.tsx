'use client';

import { useMemo } from 'react';

import { ConsumerMissingContent } from './ConsumerMissingContent';
import { ConsumerReleaseView } from './ConsumerReleaseView';
import { ExactReleaseIntentActions } from './PackageIntentActions';
import { usePinnedExactReleaseProjection } from './use-pinned-consumer-projection';

export function ConsumerExactReleasePage({
  initialProjection,
  packageId,
  version,
}: Readonly<{
  initialProjection: unknown | null;
  packageId: string;
  version: string;
}>) {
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
        unavailable={pinned.unavailable}
      />
    );
  }

  return (
    <div data-registry-source={pinned.source}>
      <ConsumerReleaseView
        release={page.release}
        history={page.history}
        isLatest={page.release.version === page.package.latestRelease?.version}
        actions={(
          <ExactReleaseIntentActions
            packageId={page.release.packageId}
            version={page.release.version}
            availability={page.release.availability}
            interactive={pinned.interactive}
            status={pinned.status}
          />
        )}
      />
    </div>
  );
}
