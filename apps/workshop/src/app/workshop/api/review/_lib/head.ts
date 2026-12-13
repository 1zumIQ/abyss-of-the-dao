import 'server-only';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type WorkshopReviewGetHandler<Arguments extends readonly unknown[]> = (
  request: Request,
  ...arguments_: Arguments
) => Promise<Response>;

/**
 * Run HEAD through the exact GET authorization and visibility path, then
 * suppress every response body while preserving its status and headers.
 */
export function createWorkshopReviewHeadHandler<
  Arguments extends readonly unknown[],
>(
  get: WorkshopReviewGetHandler<Arguments>,
): WorkshopReviewGetHandler<Arguments> {
  return (request, ...arguments_) => runPromise(Effect.gen(function* () {
    const getResponse = yield* portStep(() => get(
      new Request(request, { method: 'GET' }),
      ...arguments_,
    ));

    return new Response(null, {
      status: getResponse.status,
      statusText: getResponse.statusText,
      headers: getResponse.headers,
    });
  }));
}
