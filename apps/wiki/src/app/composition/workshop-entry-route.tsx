import 'server-only';

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { parseLocale } from '@daoyuan/i18n/core';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import { EmbedModalBridge } from '@daoyuan/modal/embed/ui/modal-bridge';
import { StandaloneCharacterPage } from '@/app/[locale]/[version]/characters/[name]/_components/StandaloneCharacterPage';
import { LoreEntryPage } from '@/features/lore/LoreEntryPage';
import { WorkshopLoreCatalog } from '@/features/lore/WorkshopLoreCatalog';
import { CharacterModalShell } from '@/features/modal/character/CharacterModalShell';
import { LoreModalShell } from '@/features/modal/lore/LoreModalShell';
import type { ModalSurfaceName } from '@/features/modal/modal-surface';
import { ModalSearchHighlightProvider } from '@/features/modal/ModalSearchHighlightProvider';
import { workshopBreadcrumbs } from '@/features/workshop-dataset/breadcrumbs';
import { workshopEntryMetadata } from '@/features/workshop-dataset/metadata';
import {
  workshopCharacterNeighbours,
  workshopEntryView,
  workshopLoreList,
  workshopLoreNeighbours,
} from '@/features/workshop-dataset/projection';
import { loadWorkshopListSearchSession, wikiWorkshopDatasets, type WorkshopEntry } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import { LoreRouteFrame } from './lore/LoreRouteFrame';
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
 * A Workshop detail page: the builtin character page or Lore entry page over
 * the Workshop entry, stepping through its kind's catalog index. A Lore
 * entry renders beside the Workshop Lore directory and its Workshop search,
 * as a builtin entry renders beside its version's. It renders no Suspense
 * boundary, so the reads (the request's catalog, the entry index, the
 * Dataset manifest, the document and the catalog index) fail the response
 * status on unusable published bytes; an entry the catalog does not publish
 * as this kind is a stored 404.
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

  if (kind === 'character') {
    const [entry, index] = await Promise.all([
      wikiWorkshopDatasets.requireEntry(entryId, 'character'),
      wikiWorkshopDatasets.requireIndex('character'),
    ]);
    const view = workshopEntryView(entry);
    return (
      <WikiRouteHeader section="workshop" breadcrumbs={workshopBreadcrumbs(locale, kind, view.document.title)}>
        <StandaloneCharacterPage
          entry={{ kind: 'workshop', workshop: view }}
          neighbours={workshopCharacterNeighbours(index, view.document.id)}
        />
      </WikiRouteHeader>
    );
  }

  const [entry, index, searchSession] = await Promise.all([
    wikiWorkshopDatasets.requireEntry(entryId, 'lore'),
    wikiWorkshopDatasets.requireIndex('lore'),
    loadWorkshopListSearchSession(),
  ]);
  const view = workshopEntryView(entry);
  const list = workshopLoreList(index);
  const { previous, next } = workshopLoreNeighbours(list, view.document.id);
  return (
    <LoreRouteFrame breadcrumbs={workshopBreadcrumbs(locale, kind, view.document.title)}>
      <CatalogSearchSessionProvider session={searchSession}>
        <WorkshopLoreCatalog source={list.source} groups={list.groups}>
          <LoreEntryPage source={{ kind: 'workshop', workshop: view }} previousEntry={previous} nextEntry={next} />
        </WorkshopLoreCatalog>
      </CatalogSearchSessionProvider>
    </LoreRouteFrame>
  );
}

/** `/embed/<kind>/workshop/<entryId>`: the entry's Modal inside an embedding host. */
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
      <WorkshopEntryModalContent entry={entry} surface="embed" />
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
  return <WorkshopEntryModalContent entry={entry} surface="default" />;
}

/** The builtin character or Lore Modal over a Workshop entry, highlighting the search it was opened from. */
function WorkshopEntryModalContent({ entry, surface }: { entry: WorkshopEntry; surface: ModalSurfaceName }) {
  const view = workshopEntryView(entry);
  const { document } = view;
  return (
    <ModalSearchHighlightProvider>
      {document.kind === 'character' ? (
        <CharacterModalShell entry={{ kind: 'workshop', workshop: { ...view, document } }} surface={surface} />
      ) : (
        <LoreModalShell source={{ kind: 'workshop', workshop: { ...view, document } }} surface={surface} />
      )}
    </ModalSearchHighlightProvider>
  );
}
