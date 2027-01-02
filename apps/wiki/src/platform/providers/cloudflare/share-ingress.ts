import 'server-only';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { refusedIngressResponse, type IngressRateLimiter } from '@daoyuan/http/ingress-rate-limit';

import { admitIngress } from './ingress-rate-limit';

/** How the framework marks a Server Action call; the Wiki's only action creates a share. */
const SERVER_ACTION_HEADERS = ['x-rsc-action', 'next-action'] as const;

/** Meters the anonymous action that stores a share before the framework. Nothing else is matched. */
export function checkShareIngress(
  request: Request,
  { SHARE_CREATE_RATE_LIMITER }: Readonly<{ SHARE_CREATE_RATE_LIMITER?: IngressRateLimiter }>,
): Promise<Response | undefined> {
  return runPromise(Effect.gen(function* () {
    if (request.method !== 'POST' || !SERVER_ACTION_HEADERS.some((name) => request.headers.has(name))) return;
    const admission = yield* admitIngress(request, 'share_create', SHARE_CREATE_RATE_LIMITER);
    if (admission.kind === 'admitted') return;
    return refusedIngressResponse(request, admission, 60);
  }));
}
