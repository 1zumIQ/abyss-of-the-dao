import { getCatalogSearchResourceResponse } from '@/shared/search/search-http';
import { wikiCatalogSearchResources } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type CatalogSearchRouteContext = Readonly<{
  params: Promise<{ version: string; resource: string }>;
}>;

export function GET(
  request: Request,
  context: CatalogSearchRouteContext,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const { version, resource } = yield* portStep(() => context.params);
    // Unusable published bytes fail the handler; the Worker entry answers the 503.
    return yield* portStep(() => getCatalogSearchResourceResponse(wikiCatalogSearchResources, version, resource, request));
  }));
}
