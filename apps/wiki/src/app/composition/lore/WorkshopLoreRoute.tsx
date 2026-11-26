import 'server-only';

import { notFound } from 'next/navigation';
import { parseLocale } from '@daoyuan/i18n/core';
import { WorkshopLoreCatalog } from '@/features/lore/WorkshopLoreCatalog';
import { workshopLoreList } from '@/features/workshop-dataset/projection';
import { loadWorkshopListSearchSession, wikiWorkshopDatasets } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import type { WorkshopListRouteParams } from '@/app/composition/workshop-list-route';
import { LoreRouteFrame } from './LoreRouteFrame';

/**
 * `/lore/workshop`: the Lore pages over the catalog's Workshop Lore index and
 * its Workshop search session. It renders no Suspense boundary, so these
 * reads fail the response status on unusable published bytes. A catalog
 * without Workshop Lore renders the overview's empty state; deployment assets
 * answer a 404 that is never stored. The stored page is the same for every
 * query string.
 */
export async function WorkshopLoreRoute({ params }: { params: Promise<WorkshopListRouteParams> }) {
  if (!parseLocale((await params).locale)) notFound();
  const [index, searchSession] = await Promise.all([
    wikiWorkshopDatasets.requireIndex('lore'),
    loadWorkshopListSearchSession('lore'),
  ]);
  const { source, groups } = workshopLoreList(index);

  return (
    <LoreRouteFrame>
      <CatalogSearchSessionProvider session={searchSession}>
        <WorkshopLoreCatalog source={source} groups={groups} />
      </CatalogSearchSessionProvider>
    </LoreRouteFrame>
  );
}
