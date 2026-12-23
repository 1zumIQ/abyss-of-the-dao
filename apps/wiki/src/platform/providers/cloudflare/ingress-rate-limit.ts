import 'server-only';

import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';

/** A Cloudflare rate limiting binding. */
export type IngressRateLimiter = Readonly<{
  limit(input: { key: string }): Promise<{ success: boolean }>;
}>;

/** The metered entry point, as its failure record names it. */
export type MeteredIngress = 'applause_read' | 'applause_write' | 'share_create' | 'share_image';

export type IngressAdmission =
  | Readonly<{ kind: 'admitted' }>
  | Readonly<{ kind: 'limited' }>
  | Readonly<{ kind: 'unavailable'; failureId: string }>;

/** A limiter that cannot answer refuses every request, so an isolate records it once per window. */
const recordOnce = createRepeatedFailures<string>();

function refuse(
  ingress: MeteredIngress,
  reason: 'limiter-failed' | 'limiter-unbound',
  error?: unknown,
): IngressAdmission {
  const failureId = recordOnce(`${ingress}:${reason}`, (suppressedRecords) => logWikiServerFailure({
    event: 'wiki_ingress_unavailable',
    operation: ingress,
    stage: 'rate_limit',
    reason,
    suppressedRecords,
  }, error));
  return { kind: 'unavailable', failureId };
}

/**
 * Meters one anonymous request by its client address. An ingress whose limiter
 * is unbound or cannot answer is unavailable, never open.
 */
export const admitIngress = Effect.fn('wiki.ingress.admit')(function* (
  request: Request,
  ingress: MeteredIngress,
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
