import 'server-only';
import { transferFailurePhase } from '@daoyuan/monitoring/failure-phase';

import { readApplauseRuntimeConfig } from '@/platform/applause';
import { probeWikiRedisReadiness, readRedisRestConfig } from '@/platform/redis/server';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

const REDIS_READINESS_DEADLINE_MS = 2_000;

type WikiReadinessFailure =
  | Readonly<{ stage: 'config'; reason: 'invalid-config' }>
  | Readonly<{
      stage: 'redis-probe';
      reason: 'timeout' | 'aborted' | 'provider-unavailable';
    }>;

class WikiReadinessError extends Error {
  constructor(readonly failure: WikiReadinessFailure, options: ErrorOptions) {
    super('Wiki community readiness failed', options);
    this.name = 'WikiReadinessError';
  }
}

export function projectWikiReadinessFailure(error: unknown): WikiReadinessFailure | Readonly<{
  stage: 'community-probe'; reason: 'probe-failed';
}> {
  return error instanceof WikiReadinessError
    ? error.failure
    : { stage: 'community-probe', reason: 'probe-failed' };
}

export function probeWikiCommunityReadiness(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  return runPromise(Effect.gen(function* () {
    const redisConfig = yield* Effect.try({
      try: () => {
        readApplauseRuntimeConfig(environment);
        return readRedisRestConfig(environment);
      },
      catch: (error) => new WikiReadinessError({ stage: 'config', reason: 'invalid-config' }, { cause: error }),
    });

    yield* portStep(() => probeWikiRedisReadiness(redisConfig, {
      operationDeadlineMs: REDIS_READINESS_DEADLINE_MS,
      retry: { retries: 0 },
      enableAutoPipelining: false,
      enableTelemetry: false,
    })).pipe(Effect.mapError((error) => {
      // The Redis client's functional AbortSignal preserves native abort errors;
      // classification uses the error name and the original error stays the cause.
      const name = error instanceof Error || error instanceof DOMException ? error.name : null;
      const mapped = new WikiReadinessError({
        stage: 'redis-probe',
        reason: name === 'TimeoutError' ? 'timeout'
          : name === 'AbortError' ? 'aborted' : 'provider-unavailable',
      }, { cause: error });
      transferFailurePhase(error, mapped);
      return mapped;
    }));
  }));
}
