'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { useMemo } from 'react';

import type {
  ConsumerRegistryActionSlots,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';
import {
  workshopDirectoryPath,
} from '@/modules/registry/domain/presentation';
import { ConsumerMissingContent } from './ConsumerMissingContent';
import {
  ConsumerPackageWithoutInstallableReleaseView,
  ConsumerReleaseView,
} from './release/ConsumerReleaseView';
import { usePinnedPackageProjection } from './use-pinned-consumer-projection';
import { usePackageCover } from './use-package-cover';
import { usePackageDownloadCount } from './use-package-download-counts';

export function ConsumerPackagePage({
  actionSlots,
  initialProjection,
  packageId,
}: Readonly<{
  actionSlots: ConsumerRegistryActionSlots;
  initialProjection: unknown | null;
  packageId: string;
}>) {
  const t = useTranslations(registryMessages);
  const {
    ExactReleaseAction,
    RegistryStatus,
    UnavailablePackageAction,
  } = actionSlots;
  const query = useMemo(() => ({
    kind: 'latest-package' as const,
    packageId,
  }), [packageId]);
  const pinned = usePinnedPackageProjection({
    initialProjection,
    query,
    routeKey: `package:${packageId}`,
  });
  const downloadCount = usePackageDownloadCount(packageId);
  const cover = usePackageCover(packageId);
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
  const release = page.detail.latestRelease;
  const back = {
    fallbackHref: workshopDirectoryPath({ query: null, type: 'all', tag: null }),
    label: t("back_to_directory"),
  } as const;
  const actions = release === null ? (
    <UnavailablePackageAction
      packageId={page.detail.packageId}
      interactive={pinned.interactive}
    />
  ) : (
    <ExactReleaseAction
      packageId={release.packageId}
      version={release.version}
      availability={release.availability}
      interactive={pinned.interactive}
    />
  );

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
      {release === null ? (
        <ConsumerPackageWithoutInstallableReleaseView
          cover={cover}
          actions={actions}
          back={back}
          downloadCount={downloadCount}
          packageId={page.detail.packageId}
          type={page.detail.type}
          publisher={page.detail.publisher}
          history={page.history}
        />
      ) : (
        <ConsumerReleaseView
          cover={cover}
          actions={actions}
          back={back}
          downloadCount={downloadCount}
          release={release}
          history={page.history}
          isLatest
        />
      )}
    </div>
  );
}
