import {
  workshopAssetPreviewHttpHandlers,
} from '@/app/workshop/api/assets/_lib/preview-handlers';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftAssetContentVersionedPreviewRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; assetId: string; contentVersion: string }>>;
}>;

export function GET(
  request: Request,
  context: DraftAssetContentVersionedPreviewRouteContext,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const { draftId, assetId, contentVersion } = yield* portStep(() => context.params);
    return yield* portStep(() => workshopAssetPreviewHttpHandlers.getDraftAssetPreview(
      request,
      Promise.resolve({ draftId, assetId, contentVersion }),
    ));
  }));
}
