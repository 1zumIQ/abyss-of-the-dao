'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { useMemo } from 'react';

import type { PublicThumbnailV1 } from '@daoyuan/registry/domain/contracts';
import { workshopDirectoryPath } from '@daoyuan/registry/domain/presentation';
import { useConsumerRegistryActions } from './ConsumerRegistryActionsContext';
import { ConsumerMissingContent } from './ConsumerMissingContent';
import { ReleaseView } from './release/ReleaseView';
import { usePackageCover } from './use-package-cover';
import { usePackageDownloadCount } from './use-package-download-counts';
import { usePinnedExactReleaseProjection } from './use-pinned-consumer-projection';

export function ConsumerExactReleasePage({
  initialProjection,
  initialContent,
  initialCover,
  packageId,
  version,
}: Readonly<{
  initialProjection: unknown | null;
  initialContent?: unknown;
  /** The package's cover as the server read it; absent when no server read the page. */
  initialCover?: PublicThumbnailV1 | null;
  packageId: string;
  version: string;
}>) {
  const t = useTranslations(registryMessages);
  const {
    ExactReleaseAction,
    RegistryStatus,
    ShareAction,
  } = useConsumerRegistryActions().slots;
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

  const isLatest = page.release.version === page.package.latestRelease?.version;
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
      <ReleaseView
        initialContent={initialContent}
        cover={cover}
        downloadCount={downloadCount}
        links={ShareAction === undefined ? null : (
          <ShareAction
            packageId={page.release.packageId}
            version={page.release.version}
            title={`${page.release.displayName} v${page.release.version}`}
          />
        )}
        release={page.release}
        history={page.history}
        isLatest={isLatest}
        // Version switches replace the package page's entry, so every version returns to the same place.
        back={{
          fallbackHref: workshopDirectoryPath({ query: null, type: 'all', tag: null }),
          label: t("back_to_directory"),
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
