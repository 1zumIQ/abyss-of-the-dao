import 'server-only';

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { parseLocale } from '@daoyuan/i18n/core';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import { EmbedModalBridge } from '@daoyuan/modal/embed/ui/modal-bridge';
import { workshopBreadcrumbs } from '@/features/workshop-dataset/breadcrumbs';
import { workshopEntryMetadata } from '@/features/workshop-dataset/metadata';
import { workshopEntryView } from '@/features/workshop-dataset/projection';
import { WorkshopEntryModalShell } from '@/features/workshop-dataset/WorkshopEntryModalShell';
import { WorkshopEntryPage } from '@/features/workshop-dataset/WorkshopEntryPage';
import { wikiWorkshopDatasets } from '@/platform/catalog';
import { WikiRouteHeader } from './WikiRouteHeader';

/** Route params of `/characters/workshop/<entryId>` and `/lore/workshop/<entryId>`. */
export type WorkshopEntryRouteParams = { locale: string; entryId: string };

export async function workshopEntryRouteMetadata(
  params: Promise<WorkshopEntryRouteParams>,
  kind: WikiEntryKind,
): Promise<Metadata> {
  const { entryId } = await params;
  const entry = await wikiWorkshopDatasets.findEntry(entryId, kind);
  return entry ? workshopEntryMetadata(workshopEntryView(entry)) : {};
}

/**
 * A Workshop detail page. It renders no Suspense boundary, so the entry read
 * (the request's catalog, the entry index, the Dataset manifest and the
 * document) fails the response status on unusable published bytes; an entry
 * the catalog does not publish as this kind is a stored 404.
 */
export async function WorkshopEntryRoute({
  params,
  kind,
}: {
  params: Promise<WorkshopEntryRouteParams>;
  kind: WikiEntryKind;
}) {
  const { locale: rawLocale, entryId } = await params;
  const locale = parseLocale(rawLocale);
  if (!locale) notFound();
  const entry = await wikiWorkshopDatasets.requireEntry(entryId, kind);
  const { workshopPackage, document } = entry;
  const breadcrumbs = workshopBreadcrumbs(locale, workshopPackage, document.kind === 'lore'
    ? { category: document.category, entryTitle: document.title }
    : { entryTitle: document.title });

  return (
    <WikiRouteHeader section="workshop" breadcrumbs={breadcrumbs}>
      <WorkshopEntryPage view={workshopEntryView(entry)} />
    </WikiRouteHeader>
  );
}

/** `/embed/<kind>/workshop/<entryId>`: the Modal entry view inside an embedding host. */
export async function WorkshopEntryEmbed({
  params,
  kind,
}: {
  params: Promise<WorkshopEntryRouteParams>;
  kind: WikiEntryKind;
}) {
  const entry = await wikiWorkshopDatasets.requireEntry((await params).entryId, kind);
  return (
    <EmbedModalBridge canonicalPath={workshopEntryPath(kind, entry.document.id)}>
      <WorkshopEntryModalShell view={workshopEntryView(entry)} surface="embed" />
    </EmbedModalBridge>
  );
}

/**
 * The route Modal of a Workshop entry, intercepted or through the `/modal`
 * transport. The slot renders no Suspense boundary, so the entry read fails
 * the response status on unusable published bytes.
 */
export async function WorkshopEntryModal({
  params,
  kind,
}: {
  params: Promise<Pick<WorkshopEntryRouteParams, 'entryId'>>;
  kind: WikiEntryKind;
}) {
  const entry = await wikiWorkshopDatasets.requireEntry((await params).entryId, kind);
  return <WorkshopEntryModalShell view={workshopEntryView(entry)} />;
}
