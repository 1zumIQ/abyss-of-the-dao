import 'server-only';

import { notFound } from 'next/navigation';
import { parseLocale } from '@daoyuan/i18n/core';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import { EmbedModalBridge } from '@daoyuan/modal/embed/ui/modal-bridge';
import { StandaloneCharacterPage } from '@/app/[locale]/[version]/characters/[name]/_components/StandaloneCharacterPage';
import { CharacterModalShell } from '@/features/modal/character/CharacterModalShell';
import type { ModalSurfaceName } from '@/features/modal/modal-surface';
import { ModalSearchHighlightProvider } from '@/features/modal/ModalSearchHighlightProvider';
import { workshopCharacterBreadcrumbs } from '@/features/workshop-dataset/breadcrumbs';
import { workshopCharacterNeighbours, workshopEntryView } from '@/features/workshop-dataset/projection';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';
import { wikiWorkshopDatasets } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { PageSources } from './PageSources';
import { WikiRouteHeader } from './WikiRouteHeader';
import type { WorkshopEntryRouteParams } from './workshop-entry-metadata';

// Characters and Lore entries have a module each: vinext loads client
// components in the groups the routes that reach them form, so one module for
// both kinds gives every Workshop page and Modal the other kind's code.

/**
 * A Workshop character's detail page: the builtin character page over the
 * Workshop entry, stepping through the character catalog index. It renders no
 * Suspense boundary, so the reads (the request's catalog, the entry index, the
 * Dataset manifest, the document and the catalog index) fail the response
 * status on unusable published bytes; an entry the catalog does not publish
 * as a character is a stored 404.
 */
export function WorkshopCharacterRoute({ params }: { params: Promise<WorkshopEntryRouteParams> }) {
  return runPromise(Effect.gen(function* () {
    const { locale: rawLocale, entryId } = yield* portStep(() => params);
    const locale = parseLocale(rawLocale);
    if (!locale) notFound();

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
          <PageSources locale={locale} page={workshopEntryPath('character', view.document.id)} section="character" version={null} />
        </StandaloneCharacterPage>
      </WikiRouteHeader>
    );
  }));
}

/** `/embed/vws/characters/<entryId>`: the entry's Modal inside an embedding host. */
export function WorkshopCharacterEmbed({ params }: { params: Promise<WorkshopEntryRouteParams> }) {
  return runPromise(Effect.gen(function* () {
    const { entryId } = yield* portStep(() => params);
    const entry = yield* portStep(() => wikiWorkshopDatasets.requireEntry(entryId, 'character'));
    return (
      <EmbedModalBridge canonicalPath={workshopEntryPath('character', entry.document.id)}>
        <WorkshopCharacterModalContent workshop={workshopEntryView(entry)} surface="embed" />
      </EmbedModalBridge>
    );
  }));
}

/**
 * The route Modal of a Workshop character, intercepted or through the
 * `/modal` transport. The slot renders no Suspense boundary, so the entry
 * read fails the response status on unusable published bytes.
 */
export function WorkshopCharacterModal({ params }: { params: Promise<Pick<WorkshopEntryRouteParams, 'entryId'>> }) {
  return runPromise(Effect.gen(function* () {
    const { entryId } = yield* portStep(() => params);
    const entry = yield* portStep(() => wikiWorkshopDatasets.requireEntry(entryId, 'character'));
    return <WorkshopCharacterModalContent workshop={workshopEntryView(entry)} surface="default" />;
  }));
}

/** The builtin character Modal over a Workshop entry, highlighting the search it was opened from. */
export function WorkshopCharacterModalContent({ workshop, surface }: {
  workshop: WorkshopEntryView<'character'>;
  surface: ModalSurfaceName;
}) {
  return (
    <ModalSearchHighlightProvider>
      <CharacterModalShell entry={{ kind: 'workshop', workshop }} surface={surface} />
    </ModalSearchHighlightProvider>
  );
}
