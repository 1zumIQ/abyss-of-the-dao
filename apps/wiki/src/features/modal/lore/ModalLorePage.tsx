import { notFound } from 'next/navigation';
import { LoreEntryModal } from '@/features/modal/lore/LoreEntryModal';
import { resolveModalLorePage, type ModalLorePageParams } from '@/features/modal/queries/route-resolution';
import { notFoundOutsideRouteDomain, requirePublishedVersion, wikiCatalog } from '@/platform/catalog';
import { resolveLoreCategory } from '@/shared/catalog/lore-reads';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type ModalLorePageProps = {
  params: Promise<ModalLorePageParams>;
};

// The slot renders no Suspense boundary, so the page applies the version rule
// (and on published Datasets reads the request's catalog and manifest) first.
export function ModalLorePage({ params }: ModalLorePageProps) {
  return runPromise(Effect.gen(function* () {
    const routeParams = yield* portStep(() => params);
    yield* portStep(() => requirePublishedVersion(routeParams.version));
    if (!resolveLoreCategory(routeParams.category)) notFoundOutsideRouteDomain();
    const resolution = yield* portStep(() => resolveModalLorePage(wikiCatalog, routeParams));
    if (resolution.kind === 'not-found') notFound();
    const { version, entry, bodyLinks } = resolution.data;
    return <LoreEntryModal source={{ kind: 'builtin', version, entry }} bodyLinks={bodyLinks} surface="default" />;
  }));
}
