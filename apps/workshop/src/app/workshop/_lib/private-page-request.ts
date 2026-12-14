import 'server-only';

import { headers } from 'next/headers';
import { cache } from 'react';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { bindWorkshopReadOnlyRequestIdentity } from './read-only-identity-service';

/** Page rendering can resolve an existing Profile without consuming API quota. */
export const workshopPageRequestIdentity = bindWorkshopReadOnlyRequestIdentity();

/**
 * The incoming request's headers as a Request for identity reads, one per
 * render and pathname. Layout and page loaders of one render then share it,
 * so the identity reads verify the session cookie once for that render.
 * React's cache never outlives the request, so no verification is reused
 * across requests.
 */
export const createPrivateWorkshopPageRequest = cache((pathname: string): Promise<Request> => runPromise(Effect.gen(function* () {
  const incoming = yield* portStep(() => headers());
  const requestHeaders = new Headers();
  incoming.forEach((value, name) => requestHeaders.set(name, value));
  return new Request(`http://workshop.internal${pathname}`, {
    method: 'GET',
    headers: requestHeaders,
    cache: 'no-store',
  });
})));
