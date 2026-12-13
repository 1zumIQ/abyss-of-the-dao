import 'server-only';

import { Ratelimit } from '@upstash/ratelimit';
import { errors } from '@upstash/redis';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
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

function parseFixedWindowReply(response: Response, raw: string, command: string) {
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

/** One fixed-window command over HTTP; transport failures leave as `QuotaTransportError`. */
function fixedWindowExchange(url: string, token: string, body: unknown, signal: AbortSignal) {
  const command = JSON.stringify(body);
  return Effect.gen(function* () {
    const response = yield* portStep(() => fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: command,
      cache: 'no-store',
      keepalive: true,
      signal,
    })).pipe(Effect.mapError((cause) => new QuotaTransportError(true, cause)));
    return yield* portStep(() => response.text()).pipe(
      Effect.flatMap((raw) => Effect.try({
        try: () => parseFixedWindowReply(response, raw, command),
        catch: (cause) => cause,
      })),
      Effect.mapError((cause) => (isExplicitNoScriptError(cause) ? cause : new QuotaTransportError(false, cause))),
    );
  });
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
  // The deadline's signal belongs to the calling operation's async context, so it is read at once.
  redis.use(({ body }) => runPromise(fixedWindowExchange(url, token, body, deadline.signal())));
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

  type LimitResult = Awaited<ReturnType<typeof limiter.limit>>;
  // Redis may already have charged a request whose headers never arrived.
  const limit = (subject: string, retry = true): Effect.Effect<LimitResult, unknown> => (
    portStep(() => deadline.run(() => limiter.limit(subject))).pipe(
      Effect.catchIf(
        (error): error is QuotaTransportError => error instanceof QuotaTransportError,
        (error) => (error.retryable && retry ? limit(subject, false) : Effect.fail(error.cause)),
      ),
    )
  );

  const admit: SiteRequestLimiter = (subject) => runPromise(Effect.gen(function* () {
    if (!/^[a-f0-9]{64}$/u.test(subject)) {
      return yield* Effect.fail(new TypeError('Invalid site rate-limit subject'));
    }
    // The quota command carries the subject in its key.
    const result = yield* limit(subject).pipe(
      Effect.mapError((error) => redactCommandEcho(error, 'site_rate_limit')),
      withFailurePhase('site_rate_limit'),
    );
    if (
      result.reason === 'timeout'
      || typeof result.success !== 'boolean'
      || result.limit !== requestsPerMinute
      || !Number.isSafeInteger(result.remaining)
      || !Number.isSafeInteger(result.reset)
      || result.reset <= 0
    ) {
      return yield* Effect.fail(new Error('Site rate limit is unavailable'));
    }
    if (result.success) return { allowed: true } as const;
    return {
      allowed: false,
      // @upstash/ratelimit states `reset` on Date.now(), so the delay is measured on that clock too.
      retryAfterSeconds: Math.max(1, Math.ceil((result.reset - Date.now()) / 1_000)),
    } as const;
  }));
  runtimes.set(environment, { url, token, runner, admit });
  return admit;
}
