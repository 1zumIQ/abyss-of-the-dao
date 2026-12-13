import 'server-only';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type WorkshopRegistryGetHandler<Arguments extends readonly unknown[]> = (
  request: Request,
  ...arguments_: Arguments
) => Promise<Response>;

/**
 * Project a Registry GET handler to HEAD without bypassing its normal
 * visibility, validation, or service path.
 */
export function createWorkshopRegistryHeadHandler<
  Arguments extends readonly unknown[],
>(
  get: WorkshopRegistryGetHandler<Arguments>,
): WorkshopRegistryGetHandler<Arguments> {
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
