import 'server-only';

import type { ReactNode } from 'react';
import type { LocalizedText } from '@daoyuan/i18n/core';
import { getPreviousBeijingWeekId } from '@daoyuan/applause/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import { VersionGalleryClient } from '@/features/gallery/VersionGalleryClient';
import { loadVersionGalleryData } from '@/features/gallery/gallery-data';
import { loadCatalogSearchSession } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { rankingsBoardPath } from '@/features/rankings/rankings-presentation';

export type VersionGalleryProps = {
  version: VersionKey;
  initialShareToastMessage?: LocalizedText;
  /** What follows the gallery on the page. */
  children?: ReactNode;
};

export function VersionGallery({
  version,
  initialShareToastMessage,
  children,
}: VersionGalleryProps) {
  return runPromise(Effect.gen(function* () {
    const [data, searchSession] = yield* Effect.all([
      portStep(() => loadVersionGalleryData(version)),
      portStep(() => loadCatalogSearchSession(version)),
    ], { concurrency: 'unbounded' });
    const latestRankingsHref = rankingsBoardPath('weekly', getPreviousBeijingWeekId(new Date()));

    return (
      <CatalogSearchSessionProvider session={searchSession}>
        <VersionGalleryClient
          initialData={data}
          rankingsHref={latestRankingsHref}
          initialShareToastMessage={initialShareToastMessage}
        >
          {children}
        </VersionGalleryClient>
      </CatalogSearchSessionProvider>
    );
  }));
}
