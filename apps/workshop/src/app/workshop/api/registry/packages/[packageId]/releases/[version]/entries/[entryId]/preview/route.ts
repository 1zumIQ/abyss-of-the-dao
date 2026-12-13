import { readWorkshopEntryPreviewHttp } from '@/platform/registry/entry-preview-http';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

export const runtime = 'nodejs';
export const dynamic = 'auto';

type Context = Readonly<{ params: Promise<{ packageId: string; version: string; entryId: string }> }>;
export function GET(request: Request, context: Context): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const params = yield* portStep(() => context.params);
    return yield* portStep(() => readWorkshopEntryPreviewHttp(request, params));
  }));
}
export const HEAD = GET;
