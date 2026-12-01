import 'server-only';

import { Ratelimit } from '@upstash/ratelimit';
import { errors } from '@upstash/redis';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { createRedisOperationDeadline } from '../operation-deadline';
import { createUpstashRedisRuntime, type UpstashRedisStoreConfig } from './redis-store';
import { isExplicitNoScriptError } from './script-executor';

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

// Keep a body read failure out of both retry handlers, including the SDK's
// NOSCRIPT fallback. The caller receives the original error for diagnostics.
class ResponseBodyError extends Error {}

async function fetchQuota(url: string, init: RequestInit & { signal: AbortSignal }): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (init.signal.aborted) throw error;
    return fetch(url, init);
  }
}

async function readFixedWindowResponse(response: Response, command: string) {
  const raw = await response.text();
  let reply: unknown;
  try {
    reply = JSON.parse(raw);
  } catch (cause) {
    throw new errors.UpstashJSONParseError(raw, { cause });
  }
  if (!reply || typeof reply !== 'object') throw new TypeError('Invalid Redis fixed-window response');
  const error = 'error' in reply ? reply.error : undefined;
  if (!response.ok) throw new errors.UpstashError(`${String(error)}, command was: ${command}`);
  if (typeof error === 'string' && error) throw new errors.UpstashError(error);
  const result = 'result' in reply ? reply.result : undefined;
  if (error != null || !Array.isArray(result) || result.length !== 2
    || !Number.isSafeInteger(result[0]) || result[0] < 1 || result[1] !== requestsPerMinute) {
    throw new TypeError('Invalid Redis fixed-window count or limit');
  }
  return { result };
}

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

  const deadline = createRedisOperationDeadline(attemptDeadlineMs);
  const { redis } = createUpstashRedisRuntime({
    url, token, failurePhasePrefix: config.failurePhasePrefix,
    automaticDeserialization: false,
    enableAutoPipelining: false,
    enableTelemetry: false,
  });
  // The pinned Redis SDK does not expose fetch. Its request middleware is the
  // boundary where this fixed-window client can distinguish headers from body.
  redis.use(async ({ body }) => {
    const command = JSON.stringify(body);
    const response = await fetchQuota(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'upstash-sync-token': redis.readYourWritesSyncToken ?? '',
      },
      body: command,
      cache: 'no-store',
      keepalive: true,
      signal: deadline.signal(),
    });
    if (response.ok) redis.readYourWritesSyncToken = response.headers.get('upstash-sync-token') ?? '';
    try {
      return await readFixedWindowResponse(response, command);
    } catch (cause) {
      if (isExplicitNoScriptError(cause)) throw cause;
      throw new ResponseBodyError('Redis fixed-window response failed', { cause });
    }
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
   * Redis requests repeat only when no response arrived: fetchQuota resends after
   * a rejected fetch, and a second attempt follows an expired attempt deadline.
   * Either may follow a request Redis already counted, so the quota errs toward
   * denial. A response is final, whether a Redis error, an undecodable body or
   * an invalid result.
   */
  const limit = async (subject: string, retry = true): ReturnType<typeof limiter.limit> => {
    try {
      return await deadline.run(() => limiter.limit(subject));
    } catch (error) {
      if (error instanceof ResponseBodyError) throw error.cause;
      if (!retry || !(error instanceof DOMException && error.name === 'TimeoutError')) throw error;
    }
    return limit(subject, false);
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
