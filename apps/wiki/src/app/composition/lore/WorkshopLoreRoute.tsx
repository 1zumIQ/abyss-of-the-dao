import 'server-only';

import { notFound } from 'next/navigation';
import { workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import { parseLocale } from '@daoyuan/i18n/core';
import { WorkshopLoreCatalog } from '@/features/lore/WorkshopLoreCatalog';
import { workshopLoreList } from '@/features/workshop-dataset/projection';
import { loadWorkshopListSearchSession, wikiWorkshopDatasets } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import type { WorkshopListRouteParams } from '@/app/composition/workshop-list-route';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { PageSources } from '../PageSources';
import { LoreRouteFrame } from './LoreRouteFrame';

/**
 * `/vws/lore`: the Lore pages over the catalog's Workshop Lore index and
 * its Workshop search session. It renders no Suspense boundary, so these
 * reads fail the response status on unusable published bytes. A catalog
 * without Workshop Lore renders the overview's empty state. The stored page
 * is the same for every query string.
 */
export function WorkshopLoreRoute({ params }: { params: Promise<WorkshopListRouteParams> }) {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale);
    if (!locale) notFound();
    const [index, searchSession] = yield* Effect.all([
      portStep(() => wikiWorkshopDatasets.findIndex('lore')),
      portStep(() => loadWorkshopListSearchSession('lore')),
    ], { concurrency: 'unbounded' });
    const { source, groups } = workshopLoreList(index);

    return (
      <LoreRouteFrame>
        <CatalogSearchSessionProvider session={searchSession}>
          <WorkshopLoreCatalog source={source} groups={groups} />
        </CatalogSearchSessionProvider>
        <PageSources locale={locale} page={workshopListPath('lore')} section="lore" version={null} />
      </LoreRouteFrame>
    );
  }));
}
