import 'server-only';

import type { Route } from 'next';
import { getPreviousBeijingWeekId } from '@daoyuan/catalog/applause/domain/periods';
import type { VersionKey } from '@daoyuan/catalog/versioning/policy';
import { GalleryClient } from '@/modules/catalog/gallery/client/GalleryClient';
import { loadVersionGalleryData } from '@/modules/catalog/gallery/server';

export type VersionGalleryProps = {
  version: VersionKey;
  initialShareToastMessage?: string;
};

export async function VersionGallery({
  version,
  initialShareToastMessage,
}: VersionGalleryProps) {
  const data = await loadVersionGalleryData(version);
  const latestRankingsHref = (
    `/applause/rankings/weekly/${getPreviousBeijingWeekId(new Date())}`
  ) as Route;

  return (
    <GalleryClient
      initialData={data}
      initialVersion={version}
      rankingsHref={latestRankingsHref}
      initialShareToastMessage={initialShareToastMessage}
    />
  );
}
