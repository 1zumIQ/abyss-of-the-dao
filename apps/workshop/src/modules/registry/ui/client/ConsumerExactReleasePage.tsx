'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { useMemo } from 'react';

import {
  packagePageRoute,
  workshopDirectoryPath,
} from '@/modules/registry/domain/presentation';
import { useConsumerRegistryActions } from './ConsumerRegistryActionsContext';
import { ConsumerMissingContent } from './ConsumerMissingContent';
import { ReleaseView } from './release/ReleaseView';
import { usePackageCover } from './use-package-cover';
import { usePackageDownloadCount } from './use-package-download-counts';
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
  const t = useTranslations(registryMessages);
  const {
    ExactReleaseAction,
    RegistryStatus,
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
      <ReleaseView
        cover={cover}
        downloadCount={downloadCount}
        release={page.release}
        history={page.history}
        isLatest={isLatest}
        back={isLatest
          ? {
            fallbackHref: workshopDirectoryPath({ query: null, type: 'all', tag: null }),
            label: t("back_to_directory"),
          }
          : {
            fallbackHref: packagePageRoute(page.release.packageId),
            label: t("back_to_package"),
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
