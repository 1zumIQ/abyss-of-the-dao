import { getPinnedModalCharacterAssetResponse } from '@/features/modal/assets/published';
import { publishedModalAssetContext } from '@/features/modal/queries/published-asset-route';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type ModalCharacterAssetRouteContext = Readonly<{
  params: Promise<{ catalog: string; version: string; asset: string }>;
}>;

/** A Modal character asset pinned by a published catalog revision, as pages of earlier deployments reference it. */
export function GET(
  _request: Request,
  context: ModalCharacterAssetRouteContext,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const params = yield* portStep(() => context.params);
    // Unusable published bytes fail the handler; the Worker entry answers the 503.
    return yield* portStep(() => getPinnedModalCharacterAssetResponse(publishedModalAssetContext(), params));
  }));
}
