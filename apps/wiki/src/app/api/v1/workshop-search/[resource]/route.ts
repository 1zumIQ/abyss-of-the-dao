import { isWorkshopSearchShard } from '@daoyuan/content/workshop-search';
import { getSearchResourceResponse } from '@/shared/search/search-http';
import { wikiWorkshopSearchResources } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type WorkshopSearchRouteContext = Readonly<{
  params: Promise<{ resource: string }>;
}>;

// The catalog's Workshop search resources, named by the search manifest
// revision alone, and outside `/workshop*`, which the Workshop Worker owns.
export function GET(
  request: Request,
  context: WorkshopSearchRouteContext,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const { resource } = yield* portStep(() => context.params);
    // Unusable published bytes fail the handler; the Worker entry answers the 503.
    return yield* portStep(() => getSearchResourceResponse(wikiWorkshopSearchResources, isWorkshopSearchShard, resource, request));
  }));
}
