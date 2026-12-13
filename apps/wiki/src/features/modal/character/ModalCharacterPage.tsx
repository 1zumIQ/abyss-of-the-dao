import { notFound, redirect } from 'next/navigation';
import { ModalCharacterRouteView } from '@/features/modal/character/ModalCharacterRouteView';
import { resolveModalCharacterAssetPage, type ModalCharacterAssetPageParams } from '@/features/modal/queries/asset-route';
import { requirePublishedVersion } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type ModalCharacterPageProps = {
  params: Promise<ModalCharacterAssetPageParams>;
};

// The slot renders no Suspense boundary, so the page applies the version rule
// (and on published Datasets reads the request's catalog and manifest) first.
export function ModalCharacterPage({ params }: ModalCharacterPageProps) {
  return runPromise(Effect.gen(function* () {
    const routeParams = yield* portStep(() => params);
    yield* portStep(() => requirePublishedVersion(routeParams.version));
    const resolution = yield* portStep(() => resolveModalCharacterAssetPage(routeParams));
    if (resolution.kind === 'not-found') notFound();
    if (resolution.kind === 'redirect') redirect(resolution.href);
    return <ModalCharacterRouteView version={resolution.version} data={resolution.data} />;
  }));
}
