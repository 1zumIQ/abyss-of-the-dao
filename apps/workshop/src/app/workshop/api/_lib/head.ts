import 'server-only';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type WorkshopGetHandler<Arguments extends readonly unknown[]> = (
  request: Request,
  ...arguments_: Arguments
) => Promise<Response>;

/**
 * Answers HEAD through a route's exact GET path, so authorization, visibility
 * and validation decide it, then drops the body and keeps status and headers.
 */
export function createWorkshopHeadHandler<
  Arguments extends readonly unknown[],
>(
  get: WorkshopGetHandler<Arguments>,
): WorkshopGetHandler<Arguments> {
  return (request, ...arguments_) => runPromise(Effect.gen(function* () {
    const getResponse = yield* portStep(() => get(
      // Frameworks may wrap incoming Requests in a tracking Proxy. Construct
      // from public HTTP fields so native Request brand checks cannot reject it.
      new Request(request.url, {
        method: 'GET',
        headers: request.headers,
        signal: request.signal,
      }),
      ...arguments_,
    ));

    return new Response(null, {
      status: getResponse.status,
      statusText: getResponse.statusText,
      headers: getResponse.headers,
    });
  }));
}
