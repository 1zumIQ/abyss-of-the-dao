import 'server-only';

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { parseLocale } from '@daoyuan/i18n/core';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset';
import { workshopBreadcrumbs } from '@/features/workshop-dataset/breadcrumbs';
import { workshopListMetadata } from '@/features/workshop-dataset/metadata';
import { workshopCharacterList, workshopLoreList } from '@/features/workshop-dataset/projection';
import { WorkshopCharacterGallery, WorkshopLoreList } from '@/features/workshop-dataset/WorkshopLists';
import { loadWorkshopListSearchSession, wikiWorkshopDatasets } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import { WikiRouteHeader } from './WikiRouteHeader';

/** Route params of `/characters/workshop` and `/lore/workshop`. */
export type WorkshopListRouteParams = { locale: string };

export async function workshopListRouteMetadata(
  params: Promise<WorkshopListRouteParams>,
  kind: WikiEntryKind,
): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  return locale ? workshopListMetadata(kind, locale) : {};
}

/**
 * A Workshop list: every public Workshop entry of its kind, from the
 * catalog's index of that kind, and the catalog's Workshop search session.
 * It renders no Suspense boundary, so these reads fail the response status
 * on unusable published bytes. A catalog without entries of the kind renders
 * the list's empty state; deployment assets answer a 404 that is never
 * stored. The stored page is the same for every query string.
 */
export async function WorkshopListRoute({
  params,
  kind,
}: {
  params: Promise<WorkshopListRouteParams>;
  kind: WikiEntryKind;
}) {
  const locale = parseLocale((await params).locale);
  if (!locale) notFound();
  const list = kind === 'character'
    ? <WorkshopCharacterGallery list={workshopCharacterList(await wikiWorkshopDatasets.requireIndex('character'))} />
    : <WorkshopLoreList list={workshopLoreList(await wikiWorkshopDatasets.requireIndex('lore'))} />;
  const searchSession = await loadWorkshopListSearchSession();

  return (
    <WikiRouteHeader section="workshop" breadcrumbs={workshopBreadcrumbs(locale, kind)}>
      <CatalogSearchSessionProvider session={searchSession}>{list}</CatalogSearchSessionProvider>
    </WikiRouteHeader>
  );
}
