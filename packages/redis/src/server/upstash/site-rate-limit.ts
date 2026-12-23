import 'server-only';

import { Ratelimit } from '@upstash/ratelimit';
import { errors } from '@upstash/redis';
import * as Clock from 'effect/Clock';
import * as Data from 'effect/Data';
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
 * When no attempt got a reply, the rejection is `SiteRateLimitUnavailable`.
 */
export type SiteRequestLimiter = (subject: string) => Promise<
  { allowed: true } | { allowed: false; retryAfterSeconds: number }
>;

const requestsPerMinute = 120;
const maximumCachedDenials = 1_024;
/** Bounds every command of one attempt, including the SDK's NOSCRIPT fallback. */
const attemptDeadlineMs = 1_000;
const maximumAttempts = 2;

/**
 * Where an attempt's exchange failed: before response headers arrived (Redis
 * may not have charged it, so it is retried), while reading the body (Redis
 * may have charged it, so it is not), or on a reply that was not a valid count.
 */
type ExchangeStage = 'headers' | 'body' | 'reply';

// The SDK checks error text for NOSCRIPT. Only an explicit Redis reply may trigger EVAL.
class QuotaTransportError extends Error {
  constructor(readonly stage: ExchangeStage, cause: unknown) {
    super('Redis fixed-window request failed', { cause });
  }
}

/** One quota attempt that got no reply: its stage, how it failed and how long it ran. */
export type SiteRateLimitAttempt = Readonly<{
  stage: 'headers' | 'body';
  failure: 'timeout' | 'transport';
  elapsedMs: number;
}>;

/**
 * No attempt got a reply from Redis. `attempts` lists each attempt in order,
 * so a report tells which attempt stalled and whether its headers had
 * arrived; the last attempt's failure is the cause and its category the reason.
 */
export class SiteRateLimitUnavailable extends Data.TaggedError('SiteRateLimitUnavailable')<{
  readonly reason: SiteRateLimitAttempt['failure'];
  readonly attempts: readonly SiteRateLimitAttempt[];
  readonly cause: unknown;
}> {
  constructor(facts: Readonly<{ attempts: readonly [...SiteRateLimitAttempt[], SiteRateLimitAttempt]; cause: unknown }>) {
    super({ ...facts, reason: facts.attempts.at(-1)!.failure });
    this.name = 'SiteRateLimitUnavailable';
    this.message = `Site rate limit got no Redis reply in ${facts.attempts.length} attempt(s)`;
  }
}

/** The limiter SDK gave no usable decision, although Redis replied with a valid count. */
class SiteRateLimitResultInvalid extends Data.TaggedError('SiteRateLimitResultInvalid')<{
  readonly reason: 'sdk-timeout' | 'invalid-result';
}> {
  readonly component = 'redis';
  override readonly message = `Site rate limit result is unusable: ${this.reason}`;
}

/**
 * A failure that got a reply from Redis after an attempt that did not keeps
 * its own identity, so reports group it by what Redis answered; the earlier
 * attempts ride on it as `siteRateLimitAttempts`.
 */
function attachEarlierAttempts(error: unknown, attempts: readonly SiteRateLimitAttempt[]): void {
  if (typeof error !== 'object' || error === null || Object.hasOwn(error, 'siteRateLimitAttempts')) return;
  // A non-extensible error keeps its own facts only.
  Reflect.defineProperty(error, 'siteRateLimitAttempts', { value: attempts, enumerable: true, configurable: true });
}

function attemptFailure(cause: unknown): SiteRateLimitAttempt['failure'] {
  return cause instanceof Error && cause.name === 'TimeoutError' ? 'timeout' : 'transport';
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
    })).pipe(Effect.mapError((cause) => new QuotaTransportError('headers', cause)));
    const raw = yield* portStep(() => response.text()).pipe(
      Effect.mapError((cause) => new QuotaTransportError('body', cause)),
    );
    return yield* Effect.try({
      try: () => parseFixedWindowReply(response, raw, command),
      catch: (cause) => (isExplicitNoScriptError(cause) ? cause : new QuotaTransportError('reply', cause)),
    });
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
  /**
   * One attempt, after the `earlier` ones that got no reply. Only an attempt
   * whose headers never arrived is retried: once they have, Redis may already
   * have charged the request. A reply that is not a valid count fails as it is.
   */
  const limit = (
    subject: string,
    earlier: readonly SiteRateLimitAttempt[] = [],
  ): Effect.Effect<LimitResult, unknown> => Effect.gen(function* () {
    const startedAt = yield* Clock.currentTimeMillis;
    return yield* portStep(() => deadline.run(() => limiter.limit(subject))).pipe(
      Effect.catchIf(
        (error): error is QuotaTransportError => error instanceof QuotaTransportError,
        (error) => Effect.gen(function* () {
          if (error.stage === 'reply') return yield* Effect.fail(error.cause);
          const attempts: [...SiteRateLimitAttempt[], SiteRateLimitAttempt] = [...earlier, {
            stage: error.stage,
            failure: attemptFailure(error.cause),
            elapsedMs: Math.max(0, (yield* Clock.currentTimeMillis) - startedAt),
          }];
          if (error.stage === 'headers' && attempts.length < maximumAttempts) return yield* limit(subject, attempts);
          return yield* Effect.fail(new SiteRateLimitUnavailable({ attempts, cause: error.cause }));
        }),
      ),
      // A retry that got a reply still reports the attempt before it.
      Effect.tapError((error) => Effect.sync(() => {
        if (earlier.length > 0 && !(error instanceof SiteRateLimitUnavailable)) attachEarlierAttempts(error, earlier);
      })),
    );
  });

  const admit: SiteRequestLimiter = (subject) => runPromise(Effect.gen(function* () {
    if (!/^[a-f0-9]{64}$/u.test(subject)) {
      return yield* Effect.fail(new TypeError('Invalid site rate-limit subject'));
    }
    // The quota command carries the subject in its key.
    const result = yield* limit(subject).pipe(
      Effect.mapError((error) => redactCommandEcho(error, 'site_rate_limit')),
      withFailurePhase('site_rate_limit'),
    );
    // The SDK's own timeout admits every request.
    if (result.reason === 'timeout') {
      return yield* Effect.fail(new SiteRateLimitResultInvalid({ reason: 'sdk-timeout' }));
    }
    if (
      typeof result.success !== 'boolean'
      || result.limit !== requestsPerMinute
      || !Number.isSafeInteger(result.remaining)
      || !Number.isSafeInteger(result.reset)
      || result.reset <= 0
    ) {
      return yield* Effect.fail(new SiteRateLimitResultInvalid({ reason: 'invalid-result' }));
    }
    if (result.success) return { allowed: true } as const;
    return {
      allowed: false,
      // @upstash/ratelimit states `reset` on Date.now(), so the delay is measured on that clock too.
      retryAfterSeconds: Math.max(1, Math.ceil((result.reset - Date.now()) / 1_000)),
    } as const;
  // Attempt times are measured on the clock the deadlines run on.
  }), runner === undefined ? {} : { runner });
  runtimes.set(environment, { url, token, runner, admit });
  return admit;
}
