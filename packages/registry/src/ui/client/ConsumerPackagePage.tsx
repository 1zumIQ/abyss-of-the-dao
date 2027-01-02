'use client';

import { workshopPackageLocalNameOf } from '@daoyuan/content/workshop-identity';
import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { useMemo } from 'react';

import type { PublicThumbnailV1 } from '@daoyuan/registry/domain/contracts';
import {
  workshopDirectoryPath,
} from '@daoyuan/registry/domain/presentation';
import { useConsumerRegistryActions } from './ConsumerRegistryActionsContext';
import { PackageFavoriteButton } from './favorites/PackageFavoriteButton';
import { ConsumerMissingContent } from './ConsumerMissingContent';
import {
  PackageWithoutInstallableReleaseView,
  ReleaseView,
} from './release/ReleaseView';
import { usePinnedPackageProjection } from './use-pinned-consumer-projection';
import { usePackageCover } from './use-package-cover';
import { usePackageDownloadCount } from './use-package-download-counts';

export function ConsumerPackagePage({
  initialProjection,
  initialContent,
  initialCover,
  packageId,
}: Readonly<{
  initialProjection: unknown | null;
  initialContent?: unknown;
  /** The package's cover as the server read it; absent when no server read the page. */
  initialCover?: PublicThumbnailV1 | null;
  packageId: string;
}>) {
  const t = useTranslations(registryMessages);
  const {
    ExactReleaseAction,
    PackageLinks,
    RegistryStatus,
    ShareAction,
    UnavailablePackageAction,
  } = useConsumerRegistryActions().slots;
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
  const cover = usePackageCover(packageId, initialCover);
  const page = pinned.projection;
  if (page === null) {
    return (
      <ConsumerMissingContent
        checking={pinned.status === 'loading'}
        failureReason={pinned.failureReason}
        failure={pinned.failure}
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
      latest
      packageId={release.packageId}
      version={release.version}
      availability={release.availability}
      interactive={pinned.interactive}
    />
  );
  const title = release?.displayName ?? workshopPackageLocalNameOf(page.detail.packageId);
  // Sharing and the favorite sit with the package's links so the hero's action row keeps its installation layout.
  const links = <>
    {PackageLinks === undefined ? null : <PackageLinks packageId={page.detail.packageId} />}
    {ShareAction === undefined ? null : <ShareAction packageId={page.detail.packageId} title={title} />}
    <PackageFavoriteButton appearance="star" packageId={page.detail.packageId} displayName={title} />
  </>;

  return (
    <div data-registry-source={pinned.source}>
      <div className="l-container">
        <RegistryStatus
          failureReason={pinned.failureReason}
          failure={pinned.failure}
          interactive={pinned.interactive}
          onRetry={pinned.retry}
          status={pinned.status}
        />
      </div>
      {release === null ? (
        <PackageWithoutInstallableReleaseView
          cover={cover}
          actions={actions}
          back={back}
          downloadCount={downloadCount}
          links={links}
          packageId={page.detail.packageId}
          type={page.detail.type}
          publisher={page.detail.publisher}
          history={page.history}
        />
      ) : (
        <ReleaseView
          initialContent={initialContent}
          cover={cover}
          actions={actions}
          back={back}
          downloadCount={downloadCount}
          links={links}
          release={release}
          history={page.history}
          isLatest
        />
      )}
    </div>
  );
}
