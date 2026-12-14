import { getPublishedModalLinksAssetResponse } from '@/features/modal/assets/published';
import { publishedModalAssetContext } from '@/features/modal/queries/published-asset-route';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type ModalLinksAssetRouteContext = Readonly<{
  params: Promise<{ manifest: string; asset: string }>;
}>;

/** A Modal links asset pinned by a published Dataset manifest revision. */
export function GET(
  _request: Request,
  context: ModalLinksAssetRouteContext,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const params = yield* portStep(() => context.params);
    // Unusable published bytes fail the handler; the Worker entry answers the 503.
    return yield* portStep(() => getPublishedModalLinksAssetResponse(publishedModalAssetContext(), params));
  }));
}
