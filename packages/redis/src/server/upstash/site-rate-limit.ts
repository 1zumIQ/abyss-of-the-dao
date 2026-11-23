import 'server-only';

import { Ratelimit } from '@upstash/ratelimit';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { createUpstashRedisRuntime, type UpstashRedisStoreConfig } from './redis-store';

/**
 * Charges one request to the subject's quota. Redis gets at most two attempts
 * of one second each; without a valid answer this rejects and callers fail closed.
 */
export type SiteRequestLimiter = (subject: string) => Promise<
  { allowed: true } | { allowed: false; retryAfterSeconds: number }
>;

const requestsPerMinute = 120;
const maximumCachedDenials = 1_024;
/** Bounds every command of one attempt, including the SDK's NOSCRIPT fallback. */
const attemptDeadlineMs = 1_000;

class DenialCache extends Map<string, number> {
  override set(key: string, reset: number): this {
    if (!this.has(key) && this.size >= maximumCachedDenials) {
      const oldest = this.keys().next();
      if (!oldest.done) this.delete(oldest.value);
    }
    return super.set(key, reset);
  }
}

const runtimes = new Map<string, {
  url: string;
  token: string;
  admit: SiteRequestLimiter;
}>();

/** Shares one counter per canonical subject across all site API callers. */
export function createUpstashSiteRateLimiter(
  config: UpstashRedisStoreConfig & { environment: string },
): SiteRequestLimiter {
  const { environment, url, token } = config;
  if (environment !== 'production' && environment !== 'preview' && environment !== 'development') {
    throw new TypeError('Invalid site rate-limit environment');
  }
  const existing = runtimes.get(environment);
  if (existing?.url === url && existing.token === token) return existing.admit;

  const { redis, runOperation } = createUpstashRedisRuntime({
    ...config,
    operationDeadlineMs: attemptDeadlineMs,
    // The SDK resends only when fetch rejected before any response, and never
    // once the attempt deadline has aborted the request.
    retry: { retries: 1, backoff: () => 0 },
    automaticDeserialization: true,
    enableAutoPipelining: false,
    enableTelemetry: false,
  });
  const limiter = new Ratelimit({
    redis,
    prefix: `daoyuan:ratelimit:v1:${environment}`,
    limiter: Ratelimit.fixedWindow(requestsPerMinute, '60 s'),
    analytics: false,
    dynamicLimits: false,
    enableProtection: false,
    timeout: 0,
    ephemeralCache: new DenialCache(),
  });

  /**
   * Redis requests repeat only when no response arrived: the SDK resends after
   * a rejected fetch, and a second attempt follows an expired attempt deadline.
   * Either may follow a request Redis already counted, so the quota errs toward
   * denial. A response is final, whether a Redis error, an undecodable body or
   * an invalid result.
   */
  const limit = async (subject: string) => {
    try {
      return await runOperation(() => limiter.limit(subject));
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'TimeoutError')) throw error;
      return runOperation(() => limiter.limit(subject));
    }
  };

  const admit: SiteRequestLimiter = async (subject) => {
    if (!/^[a-f0-9]{64}$/u.test(subject)) {
      throw new TypeError('Invalid site rate-limit subject');
    }
    const result = await runFailurePhase('site_rate_limit', () => limit(subject));
    if (
      result.reason === 'timeout'
      || typeof result.success !== 'boolean'
      || result.limit !== requestsPerMinute
      || !Number.isSafeInteger(result.remaining)
      || !Number.isSafeInteger(result.reset)
      || result.reset <= 0
    ) {
      throw new Error('Site rate limit is unavailable');
    }
    if (result.success) return { allowed: true };
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((result.reset - Date.now()) / 1_000)),
    };
  };
  runtimes.set(environment, { url, token, admit });
  return admit;
}
