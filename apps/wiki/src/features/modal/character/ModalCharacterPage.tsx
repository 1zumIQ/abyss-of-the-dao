import { notFound, redirect } from 'next/navigation';
import { BuiltinCharacterModal } from '@/features/modal/character/CharacterEntryModal';
import { resolveModalCharacterPage, type ModalCharacterPageParams } from '@/features/modal/queries/route-resolution';
import { requirePublishedVersion, wikiCatalog } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type ModalCharacterPageProps = {
  params: Promise<ModalCharacterPageParams>;
};

// The slot renders no Suspense boundary, so the page applies the version rule
// (and on published Datasets reads the request's catalog and manifest) first.
export function ModalCharacterPage({ params }: ModalCharacterPageProps) {
  return runPromise(Effect.gen(function* () {
    const routeParams = yield* portStep(() => params);
    yield* portStep(() => requirePublishedVersion(routeParams.version));
    const resolution = yield* portStep(() => resolveModalCharacterPage(wikiCatalog, routeParams));
    if (resolution.kind === 'not-found') notFound();
    if (resolution.kind === 'redirect') redirect(resolution.href);
    return <BuiltinCharacterModal data={resolution.data} surface="default" />;
  }));
}
