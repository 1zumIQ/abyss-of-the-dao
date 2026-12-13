import { createWikiCatalogProjectionResponse } from '@/shared/catalog/projection-resource';
import { getFortuneDescriptionsResource } from '@/features/fortune/data';
import { requirePublishedVersion } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

const NO_STORE = { 'Cache-Control': 'no-store', 'CDN-Cache-Control': 'no-store' };

type FortuneDescriptionsRouteContext = Readonly<{
  params: Promise<{ version: string }>;
}>;

export function GET(
  request: Request,
  context: FortuneDescriptionsRouteContext,
) {
  return runPromise(Effect.gen(function* () {
    const routeParams = yield* portStep(() => context.params);
    const version = yield* portStep(() => requirePublishedVersion(routeParams.version));
    const query = new URL(request.url).searchParams;
    const revision = query.get('revision');
    if (query.size !== (revision === null ? 0 : 1) || (revision !== null && !/^sha256:[a-f0-9]{64}$/u.test(revision))) {
      return new Response(null, { status: 400, headers: NO_STORE });
    }
    const resource = yield* portStep(() => getFortuneDescriptionsResource(version));
    // The unpinned URL still serves current content, but has no immutable identity.
    if (revision === null) return createWikiCatalogProjectionResponse(resource, NO_STORE);
    if (revision !== resource.revision) return new Response(null, { status: 410, headers: NO_STORE });
    return createWikiCatalogProjectionResponse(resource, { 'CDN-Cache-Control': 'public, max-age=31536000, immutable' });
  }));
}
