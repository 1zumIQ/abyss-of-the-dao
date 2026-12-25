import 'server-only';

import { notFound } from 'next/navigation';
import { parseLocale } from '@daoyuan/i18n/core';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import { EmbedModalBridge } from '@daoyuan/modal/embed/ui/modal-bridge';
import { WorkshopLoreEntryPage } from '@/features/lore/WorkshopLoreEntryPage';
import { LoreModalShell } from '@/features/modal/lore/LoreModalShell';
import type { ModalSurfaceName } from '@/features/modal/modal-surface';
import { ModalSearchHighlightProvider } from '@/features/modal/ModalSearchHighlightProvider';
import { workshopEntryView, workshopLoreList, workshopLoreNeighbours } from '@/features/workshop-dataset/projection';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';
import { wikiWorkshopDatasets } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { LoreRouteFrame } from './lore/LoreRouteFrame';
import { PageSources } from './PageSources';
import type { WorkshopEntryRouteParams } from './workshop-entry-metadata';

/**
 * A Workshop Lore entry's detail page: the builtin entry page over the
 * Workshop entry, stepping through the Lore catalog index. It shows beside
 * the Workshop Lore directory and its Workshop search, as a builtin entry
 * shows beside its version's, but the browser loads those, so the page
 * renders only what its entry and neighbours say. It renders no Suspense
 * boundary, so the reads (the request's catalog, the entry index, the
 * Dataset manifest, the document and the catalog index) fail the response
 * status on unusable published bytes; an entry the catalog does not publish
 * as Lore is a stored 404.
 */
export function WorkshopLoreEntryRoute({ params }: { params: Promise<WorkshopEntryRouteParams> }) {
  return runPromise(Effect.gen(function* () {
    const { locale: rawLocale, entryId } = yield* portStep(() => params);
    const locale = parseLocale(rawLocale);
    if (!locale) notFound();

    const [entry, index] = yield* Effect.all([
      portStep(() => wikiWorkshopDatasets.requireEntry(entryId, 'lore')),
      portStep(() => wikiWorkshopDatasets.findIndex('lore')),
    ], { concurrency: 'unbounded' });
    const view = workshopEntryView(entry);
    const { previous, next } = workshopLoreNeighbours(workshopLoreList(index), view.document.id);
    return (
      <LoreRouteFrame>
        <WorkshopLoreEntryPage workshop={view} previousEntry={previous} nextEntry={next} />
        <PageSources locale={locale} page={workshopEntryPath('lore', view.document.id)} section="lore" version={null} />
      </LoreRouteFrame>
    );
  }));
}

/** `/embed/vws/lore/<entryId>`: the entry's Modal inside an embedding host. */
export function WorkshopLoreEntryEmbed({ params }: { params: Promise<WorkshopEntryRouteParams> }) {
  return runPromise(Effect.gen(function* () {
    const { entryId } = yield* portStep(() => params);
    const entry = yield* portStep(() => wikiWorkshopDatasets.requireEntry(entryId, 'lore'));
    return (
      <EmbedModalBridge canonicalPath={workshopEntryPath('lore', entry.document.id)}>
        <WorkshopLoreEntryModalContent workshop={workshopEntryView(entry)} surface="embed" />
      </EmbedModalBridge>
    );
  }));
}

/**
 * The route Modal of a Workshop Lore entry, intercepted or through the
 * `/modal` transport. The slot renders no Suspense boundary, so the entry
 * read fails the response status on unusable published bytes.
 */
export function WorkshopLoreEntryModal({ params }: { params: Promise<Pick<WorkshopEntryRouteParams, 'entryId'>> }) {
  return runPromise(Effect.gen(function* () {
    const { entryId } = yield* portStep(() => params);
    const entry = yield* portStep(() => wikiWorkshopDatasets.requireEntry(entryId, 'lore'));
    return <WorkshopLoreEntryModalContent workshop={workshopEntryView(entry)} surface="default" />;
  }));
}

/** The builtin Lore Modal over a Workshop entry, highlighting the search it was opened from. */
export function WorkshopLoreEntryModalContent({ workshop, surface }: {
  workshop: WorkshopEntryView<'lore'>;
  surface: ModalSurfaceName;
}) {
  return (
    <ModalSearchHighlightProvider>
      <LoreModalShell source={{ kind: 'workshop', workshop }} surface={surface} />
    </ModalSearchHighlightProvider>
  );
}
