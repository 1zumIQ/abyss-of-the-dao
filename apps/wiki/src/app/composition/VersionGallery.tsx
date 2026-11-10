import 'server-only';

import type { Route } from 'next';
import type { LocalizedText } from '@daoyuan/i18n/core';
import { getPreviousBeijingWeekId } from '@daoyuan/applause/domain/periods';
import type { VersionKey } from '@daoyuan/content/versioning/policy';
import { GalleryClient } from '@/features/gallery/GalleryClient';
import { loadVersionGalleryData } from '@/features/gallery/gallery-data';
import { loadCatalogSearchSession } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';

export type VersionGalleryProps = {
  version: VersionKey;
  initialShareToastMessage?: LocalizedText;
};

export async function VersionGallery({
  version,
  initialShareToastMessage,
}: VersionGalleryProps) {
  const [data, searchSession] = await Promise.all([
    loadVersionGalleryData(version),
    loadCatalogSearchSession(version),
  ]);
  const latestRankingsHref = (
    `/applause/rankings/weekly/${getPreviousBeijingWeekId(new Date())}`
  ) as Route;

  return (
    <CatalogSearchSessionProvider session={searchSession}>
      <GalleryClient
        initialData={data}
        initialVersion={version}
        rankingsHref={latestRankingsHref}
        initialShareToastMessage={initialShareToastMessage}
      />
    </CatalogSearchSessionProvider>
  );
}
