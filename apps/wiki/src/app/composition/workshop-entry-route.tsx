import 'server-only';

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { parseLocale } from '@daoyuan/i18n/core';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import { EmbedModalBridge } from '@daoyuan/modal/embed/ui/modal-bridge';
import { StandaloneCharacterPage } from '@/app/[locale]/[version]/characters/[name]/_components/StandaloneCharacterPage';
import { LoreEntryPage } from '@/features/lore/LoreEntryPage';
import { CharacterModalShell } from '@/features/modal/character/CharacterModalShell';
import { LoreModalShell } from '@/features/modal/lore/LoreModalShell';
import type { ModalSurfaceName } from '@/features/modal/modal-surface';
import { ModalSearchHighlightProvider } from '@/features/modal/ModalSearchHighlightProvider';
import { workshopBreadcrumbs } from '@/features/workshop-dataset/breadcrumbs';
import { workshopEntryMetadata } from '@/features/workshop-dataset/metadata';
import { workshopEntryView } from '@/features/workshop-dataset/projection';
import { wikiWorkshopDatasets, type WorkshopEntry } from '@/platform/catalog';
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
 * the Workshop entry. It renders no Suspense boundary, so the entry read (the
 * request's catalog, the entry index, the Dataset manifest and the document)
 * fails the response status on unusable published bytes; an entry the
 * catalog does not publish as this kind is a stored 404.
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
  const view = workshopEntryView(await wikiWorkshopDatasets.requireEntry(entryId, kind));
  const { document } = view;
  const breadcrumbs = workshopBreadcrumbs(locale, kind, document.title);

  return document.kind === 'character' ? (
    <WikiRouteHeader section="workshop" breadcrumbs={breadcrumbs}>
      <StandaloneCharacterPage entry={{ kind: 'workshop', workshop: { ...view, document } }} />
    </WikiRouteHeader>
  ) : (
    <LoreRouteFrame breadcrumbs={breadcrumbs}>
      <section className="c-character-detail__reader-panel c-lore-page__reader" aria-labelledby="lore-entry-title">
        <LoreEntryPage source={{ kind: 'workshop', workshop: { ...view, document } }} />
      </section>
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
