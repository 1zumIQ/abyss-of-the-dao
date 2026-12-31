import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';

/** A Cloudflare rate limiting binding. */
export type IngressRateLimiter = Readonly<{
  limit(input: { key: string }): Promise<{ success: boolean }>;
}>;

export type IngressAdmission =
  | Readonly<{ kind: 'admitted' }>
  | Readonly<{ kind: 'limited' }>
  | Readonly<{ kind: 'unavailable'; failureId: string }>;

/** Why an entry point admits nobody, as its failure record states it. */
export type IngressUnavailable<Ingress extends string> = Readonly<{
  operation: Ingress;
  stage: 'rate_limit';
  reason: 'limiter-failed' | 'limiter-unbound';
  suppressedRecords: number;
}>;

/**
 * Meters anonymous requests by client address. An entry point whose limiter
 * is unbound or cannot answer is unavailable, never open. Such a limiter
 * refuses every request, so an isolate writes one record per window.
 */
export function createIngressAdmission<Ingress extends string>(
  report: (facts: IngressUnavailable<Ingress>, error?: unknown) => string,
) {
  const recordOnce = createRepeatedFailures<string>();
  const refuse = (operation: Ingress, reason: IngressUnavailable<Ingress>['reason'], error?: unknown): IngressAdmission => ({
    kind: 'unavailable',
    failureId: recordOnce(`${operation}:${reason}`, (suppressedRecords) => (
      report({ operation, stage: 'rate_limit', reason, suppressedRecords }, error)
    )),
  });
  return Effect.fn('http.ingress.admit')(function* (
    request: Request,
    ingress: Ingress,
    limiter: IngressRateLimiter | undefined,
  ) {
    if (!limiter) return refuse(ingress, 'limiter-unbound');
    // Cloudflare supplies this header at ingress. Requests without it (including
    // local requests) share a bucket instead of trusting a forwarded address.
    const key = request.headers.get('CF-Connecting-IP') || 'unattributed';
    return yield* portStep(() => limiter.limit({ key })).pipe(Effect.match({
      onSuccess: ({ success }): IngressAdmission => ({ kind: success ? 'admitted' : 'limited' }),
      onFailure: (error) => refuse(ingress, 'limiter-failed', error),
    }));
  });
}

/** The plain, uncached answer to a request that was not admitted. */
export function refusedIngressResponse(
  request: Request,
  admission: Exclude<IngressAdmission, { kind: 'admitted' }>,
  /** The window of the limit, so a client retries once its bucket has reset. */
  limitWindowSeconds: number,
): Response {
  const limited = admission.kind === 'limited';
  return new Response(request.method === 'HEAD' ? null : limited ? 'Too many requests' : 'Service is temporarily unavailable', {
    status: limited ? 429 : 503,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'Cloudflare-CDN-Cache-Control': 'no-store',
      'Retry-After': String(limited ? limitWindowSeconds : 60),
      ...(limited ? {} : { [FAILURE_ID_HEADER]: admission.failureId }),
    },
  });
}
