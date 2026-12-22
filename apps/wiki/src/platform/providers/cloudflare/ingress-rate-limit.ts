import 'server-only';

import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

/** A Cloudflare rate limiting binding. */
export type IngressRateLimiter = Readonly<{
  limit(input: { key: string }): Promise<{ success: boolean }>;
}>;

/**
 * Meters one anonymous request by its client address. An ingress whose limiter
 * is unbound or cannot answer is unavailable, never open.
 */
export function admitIngress(
  request: Request,
  limiter: IngressRateLimiter | undefined,
): Effect.Effect<'admitted' | 'limited' | 'unavailable'> {
  if (!limiter) return Effect.succeed('unavailable');
  // Cloudflare supplies this header at ingress. Requests without it (including
  // local requests) share a bucket instead of trusting a forwarded address.
  const key = request.headers.get('CF-Connecting-IP') || 'unattributed';
  return portStep(() => limiter.limit({ key })).pipe(Effect.match({
    onSuccess: ({ success }) => (success ? 'admitted' : 'limited'),
    onFailure: () => 'unavailable',
  }));
}
