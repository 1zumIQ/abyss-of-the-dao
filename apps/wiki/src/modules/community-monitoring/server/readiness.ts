import 'server-only';
import { transferFailurePhase } from '@daoyuan/monitoring/failure-phase';

import { readApplauseRuntimeConfig } from '@/modules/catalog/applause/server';
import {
  probeUpstashRedisReadiness,
  readRedisRestConfig,
} from '@/platform/redis/server';

const REDIS_READINESS_DEADLINE_MS = 2_000;

type WikiReadinessFailure =
  | Readonly<{ stage: 'config'; reason: 'invalid-config' }>
  | Readonly<{
      stage: 'redis-probe';
      reason: 'timeout' | 'aborted' | 'provider-unavailable';
    }>;

class WikiReadinessError extends Error {
  constructor(readonly failure: WikiReadinessFailure) {
    super('Wiki community readiness failed');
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

export async function probeWikiCommunityReadiness(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  let redisConfig: ReturnType<typeof readRedisRestConfig>;
  try {
    readApplauseRuntimeConfig(environment);
    redisConfig = readRedisRestConfig(environment);
  } catch {
    throw new WikiReadinessError({ stage: 'config', reason: 'invalid-config' });
  }

  try {
    await probeUpstashRedisReadiness({
      ...redisConfig,
      operationDeadlineMs: REDIS_READINESS_DEADLINE_MS,
      retry: { retries: 0 },
      enableAutoPipelining: false,
      enableTelemetry: false,
    });
  } catch (error) {
    // The Redis client's functional AbortSignal preserves native abort errors.
    // Upstash/provider messages may include private URLs or commands: never parse them.
    const name = error instanceof Error || error instanceof DOMException ? error.name : null;
    const mapped = new WikiReadinessError({
      stage: 'redis-probe',
      reason: name === 'TimeoutError' ? 'timeout'
        : name === 'AbortError' ? 'aborted' : 'provider-unavailable',
    });
    transferFailurePhase(error, mapped);
    throw mapped;
  }
}
