import 'server-only';

import type { Route } from 'next';
import type { LocalizedText } from '@daoyuan/i18n/core';
import { getPreviousBeijingWeekId } from '@daoyuan/applause/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import { GalleryClient } from '@/features/gallery/GalleryClient';
import { loadVersionGalleryData } from '@/features/gallery/gallery-data';
import { loadCatalogSearchSession } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export type VersionGalleryProps = {
  version: VersionKey;
  initialShareToastMessage?: LocalizedText;
};

export function VersionGallery({
  version,
  initialShareToastMessage,
}: VersionGalleryProps) {
  return runPromise(Effect.gen(function* () {
    const [data, searchSession] = yield* Effect.all([
      portStep(() => loadVersionGalleryData(version)),
      portStep(() => loadCatalogSearchSession(version)),
    ], { concurrency: 'unbounded' });
    const latestRankingsHref = (
      `/applause/rankings/weekly/${getPreviousBeijingWeekId(new Date())}`
    ) as Route;

    return (
      <CatalogSearchSessionProvider session={searchSession}>
        <GalleryClient
          initialData={data}
          rankingsHref={latestRankingsHref}
          initialShareToastMessage={initialShareToastMessage}
        />
      </CatalogSearchSessionProvider>
    );
  }));
}
