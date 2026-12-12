import 'server-only';

import { Ratelimit } from '@upstash/ratelimit';
import { errors } from '@upstash/redis';
import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import type { RedisRestConfig } from '@daoyuan/redis/config';
import { createRedisOperationDeadline } from '../operation-deadline';
import { redactCommandEcho } from './command-echo';
import { createUpstashRedisRuntime } from './redis-store';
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

// The SDK checks error text for NOSCRIPT. Only an explicit Redis reply may trigger EVAL.
class QuotaTransportError extends Error {
  constructor(readonly retryable: boolean, cause: unknown) {
    super('Redis fixed-window request failed', { cause });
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
  runner: EffectRunner | undefined;
  admit: SiteRequestLimiter;
}>();

/** Shares one counter per canonical subject across all site API callers. */
export function createUpstashSiteRateLimiter(
  config: RedisRestConfig & {
    environment: string;
    /** Runs the attempt deadlines; tests pass a runner with a virtual clock. */
    runner?: EffectRunner;
  },
): SiteRequestLimiter {
  const { environment, url, token, runner } = config;
  if (environment !== 'production' && environment !== 'preview' && environment !== 'development') {
    throw new TypeError('Invalid site rate-limit environment');
  }
  const existing = runtimes.get(environment);
  // A limiter whose deadlines run on another runner (a test's virtual clock) is not reused.
  if (existing?.url === url && existing.token === token && existing.runner === runner) return existing.admit;

  const deadline = createRedisOperationDeadline(attemptDeadlineMs, {
    operation: 'site_rate_limit',
    ...(runner === undefined ? {} : { runner }),
  });
  const { redis } = createUpstashRedisRuntime({
    url, token,
    automaticDeserialization: false,
    enableAutoPipelining: false,
  });
  // The pinned Redis SDK does not expose fetch. Its request middleware is the
  // boundary where this fixed-window client can distinguish headers from body.
  redis.use(async ({ body }) => {
    const command = JSON.stringify(body);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: command,
        cache: 'no-store',
        keepalive: true,
        signal: deadline.signal(),
      });
    } catch (cause) {
      throw new QuotaTransportError(true, cause);
    }
    try {
      return await readFixedWindowResponse(response, command);
    } catch (cause) {
      if (isExplicitNoScriptError(cause)) throw cause;
      throw new QuotaTransportError(false, cause);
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

  // Redis may already have charged a request whose headers never arrived.
  const limit = async (subject: string, retry = true): ReturnType<typeof limiter.limit> => {
    try {
      return await deadline.run(() => limiter.limit(subject));
    } catch (error) {
      if (!(error instanceof QuotaTransportError)) throw error;
      if (error.retryable && retry) return limit(subject, false);
      throw error.cause;
    }
  };

  const admit: SiteRequestLimiter = async (subject) => {
    if (!/^[a-f0-9]{64}$/u.test(subject)) {
      throw new TypeError('Invalid site rate-limit subject');
    }
    // The quota command carries the subject in its key.
    const result = await runFailurePhase('site_rate_limit', () => limit(subject).catch((error: unknown) => {
      throw redactCommandEcho(error, 'site_rate_limit');
    }));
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
      // @upstash/ratelimit states `reset` on Date.now(), so the delay is measured on that clock too.
      retryAfterSeconds: Math.max(1, Math.ceil((result.reset - Date.now()) / 1_000)),
    };
  };
  runtimes.set(environment, { url, token, runner, admit });
  return admit;
}
