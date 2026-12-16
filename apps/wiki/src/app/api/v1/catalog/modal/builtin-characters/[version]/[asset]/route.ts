import { getPublishedModalCharacterAssetResponse } from '@/features/modal/assets/published';
import { publishedModalAssetContext } from '@/features/modal/queries/published-asset-route';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type ModalCharacterAssetRouteContext = Readonly<{
  params: Promise<{ version: string; asset: string }>;
}>;

/** A builtin Modal character asset, named by its digest and rebuilt from the current catalog. */
export function GET(
  _request: Request,
  context: ModalCharacterAssetRouteContext,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const params = yield* portStep(() => context.params);
    // Unusable published bytes fail the handler; the Worker entry answers the 503.
    return yield* portStep(() => getPublishedModalCharacterAssetResponse(publishedModalAssetContext(), params));
  }));
}
