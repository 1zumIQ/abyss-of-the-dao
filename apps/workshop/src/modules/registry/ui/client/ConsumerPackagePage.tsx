'use client';

import { useMemo } from 'react';

import { ConsumerMissingContent } from './ConsumerMissingContent';
import {
  ConsumerPackageWithoutInstallableReleaseView,
  ConsumerReleaseView,
} from './ConsumerReleaseView';
import {
  ExactReleaseIntentActions,
  UnavailablePackageIntentActions,
} from './PackageIntentActions';
import { usePinnedPackageProjection } from './use-pinned-consumer-projection';

export function ConsumerPackagePage({
  initialProjection,
  packageId,
}: Readonly<{
  initialProjection: unknown | null;
  packageId: string;
}>) {
  const query = useMemo(() => ({
    kind: 'latest-package' as const,
    packageId,
  }), [packageId]);
  const pinned = usePinnedPackageProjection({
    initialProjection,
    query,
    routeKey: `package:${packageId}`,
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
  const release = page.detail.latestRelease;
  const actions = release === null ? (
    <UnavailablePackageIntentActions
      packageId={page.detail.packageId}
      interactive={pinned.interactive}
      status={pinned.status}
    />
  ) : (
    <ExactReleaseIntentActions
      packageId={release.packageId}
      version={release.version}
      availability={release.availability}
      interactive={pinned.interactive}
      status={pinned.status}
    />
  );

  return (
    <div data-registry-source={pinned.source}>
      {release === null ? (
        <ConsumerPackageWithoutInstallableReleaseView
          actions={actions}
          packageId={page.detail.packageId}
          type={page.detail.type}
          publisher={page.detail.publisher}
          history={page.history}
        />
      ) : (
        <ConsumerReleaseView
          actions={actions}
          release={release}
          history={page.history}
          isLatest
        />
      )}
    </div>
  );
}
