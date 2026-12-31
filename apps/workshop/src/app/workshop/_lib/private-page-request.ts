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
 * Session verification is keyed by Request identity. The whole private render
 * shares one credential source, including the layout, regardless of which leaf
 * supplies the path for diagnostics. React starts a fresh cache per request.
 */
export const createPrivateWorkshopPageRequest = cache((): Promise<Request> => runPromise(Effect.gen(function* () {
  const incoming = yield* portStep(() => headers());
  const requestHeaders = new Headers();
  incoming.forEach((value, name) => requestHeaders.set(name, value));
  return new Request('http://workshop.internal/workshop', {
    method: 'GET',
    headers: requestHeaders,
    cache: 'no-store',
  });
})));
