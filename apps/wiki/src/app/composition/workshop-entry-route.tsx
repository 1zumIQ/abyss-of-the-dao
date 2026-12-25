import 'server-only';

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { parseLocale } from '@daoyuan/i18n/core';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import { EmbedModalBridge } from '@daoyuan/modal/embed/ui/modal-bridge';
import { StandaloneCharacterPage } from '@/app/[locale]/[version]/characters/[name]/_components/StandaloneCharacterPage';
import { WorkshopLoreEntryPage } from '@/features/lore/WorkshopLoreEntryPage';
import { CharacterModalShell } from '@/features/modal/character/CharacterModalShell';
import { LoreModalShell } from '@/features/modal/lore/LoreModalShell';
import type { ModalSurfaceName } from '@/features/modal/modal-surface';
import { ModalSearchHighlightProvider } from '@/features/modal/ModalSearchHighlightProvider';
import { workshopCharacterBreadcrumbs } from '@/features/workshop-dataset/breadcrumbs';
import { workshopEntryMetadata } from '@/features/workshop-dataset/metadata';
import {
  workshopCharacterNeighbours,
  workshopEntryView,
  workshopLoreList,
  workshopLoreNeighbours,
} from '@/features/workshop-dataset/projection';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';
import { wikiWorkshopDatasets, type WorkshopEntry } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { LoreRouteFrame } from './lore/LoreRouteFrame';
import { PageSources } from './PageSources';
import { WikiRouteHeader } from './WikiRouteHeader';

/** Route params of `/vws/characters/<entryId>` and `/vws/lore/<entryId>`. */
export type WorkshopEntryRouteParams = { locale: string; entryId: string };

export function workshopEntryRouteMetadata(
  params: Promise<WorkshopEntryRouteParams>,
  kind: WikiEntryKind,
): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const { locale: rawLocale, entryId } = yield* portStep(() => params);
    const locale = parseLocale(rawLocale);
    if (!locale) return {};
    const entry = yield* portStep(() => wikiWorkshopDatasets.findEntry(entryId, kind));
    return entry ? workshopEntryMetadata(workshopEntryView(entry), locale) : {};
  }));
}

/**
 * A Workshop detail page: the builtin character page or Lore entry page over
 * the Workshop entry, stepping through its kind's catalog index. A Lore
 * entry shows beside the Workshop Lore directory and its Workshop search, as
 * a builtin entry shows beside its version's, but the browser loads those,
 * so the page renders only what its entry and neighbours say. It renders no Suspense
 * boundary, so the reads (the request's catalog, the entry index, the
 * Dataset manifest, the document and the catalog index) fail the response
 * status on unusable published bytes; an entry the catalog does not publish
 * as this kind is a stored 404.
 */
export function WorkshopEntryRoute({
  params,
  kind,
}: {
  params: Promise<WorkshopEntryRouteParams>;
  kind: WikiEntryKind;
}) {
  return runPromise(Effect.gen(function* () {
    const { locale: rawLocale, entryId } = yield* portStep(() => params);
    const locale = parseLocale(rawLocale);
    if (!locale) notFound();

    const sources = ({ document }: WorkshopEntryView) => (
      <PageSources locale={locale} page={workshopEntryPath(kind, document.id)} section={kind} version={null} />
    );

    if (kind === 'character') {
      const [entry, index] = yield* Effect.all([
        portStep(() => wikiWorkshopDatasets.requireEntry(entryId, 'character')),
        portStep(() => wikiWorkshopDatasets.findIndex('character')),
      ], { concurrency: 'unbounded' });
      const view = workshopEntryView(entry);
      return (
        <WikiRouteHeader section="character" breadcrumbs={workshopCharacterBreadcrumbs(locale, view.document.title)}>
          <StandaloneCharacterPage
            entry={{ kind: 'workshop', workshop: view }}
            neighbours={workshopCharacterNeighbours(index, view.document.id)}
          >
            {sources(view)}
          </StandaloneCharacterPage>
        </WikiRouteHeader>
      );
    }

    const [entry, index] = yield* Effect.all([
      portStep(() => wikiWorkshopDatasets.requireEntry(entryId, 'lore')),
      portStep(() => wikiWorkshopDatasets.findIndex('lore')),
    ], { concurrency: 'unbounded' });
    const view = workshopEntryView(entry);
    const { previous, next } = workshopLoreNeighbours(workshopLoreList(index), view.document.id);
    return (
      <LoreRouteFrame>
        <WorkshopLoreEntryPage workshop={view} previousEntry={previous} nextEntry={next} />
        {sources(view)}
      </LoreRouteFrame>
    );
  }));
}

/** `/embed/vws/<kind>/<entryId>`: the entry's Modal inside an embedding host. */
export function WorkshopEntryEmbed({
  params,
  kind,
}: {
  params: Promise<WorkshopEntryRouteParams>;
  kind: WikiEntryKind;
}) {
  return runPromise(Effect.gen(function* () {
    const routeParams = yield* portStep(() => params);
    const entry = yield* portStep(() => wikiWorkshopDatasets.requireEntry(routeParams.entryId, kind));
    return (
      <EmbedModalBridge canonicalPath={workshopEntryPath(kind, entry.document.id)}>
        <WorkshopEntryModalContent entry={entry} surface="embed" />
      </EmbedModalBridge>
    );
  }));
}

/**
 * The route Modal of a Workshop entry, intercepted or through the `/modal`
 * transport. The slot renders no Suspense boundary, so the entry read fails
 * the response status on unusable published bytes.
 */
export function WorkshopEntryModal({
  params,
  kind,
}: {
  params: Promise<Pick<WorkshopEntryRouteParams, 'entryId'>>;
  kind: WikiEntryKind;
}) {
  return runPromise(Effect.gen(function* () {
    const routeParams = yield* portStep(() => params);
    const entry = yield* portStep(() => wikiWorkshopDatasets.requireEntry(routeParams.entryId, kind));
    return <WorkshopEntryModalContent entry={entry} surface="default" />;
  }));
}

/** The builtin character or Lore Modal over a Workshop entry, highlighting the search it was opened from. */
export function WorkshopEntryModalContent({ entry, surface }: { entry: WorkshopEntry; surface: ModalSurfaceName }) {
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
